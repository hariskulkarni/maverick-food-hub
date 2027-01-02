/** Data retention on a real database: off deletes nothing, on removes only what is due. */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma, makeAccount, makeAttempt, uid } from './fixtures';
import { dataRetentionEnabled, previewDataRetention, runDataRetention, setDataRetentionEnabled } from '@/server/data-retention';
import { runRetention } from '@/server/observability/retention';

const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
const OLD = ago(366);
const RECENT = ago(364);

async function seed() {
  const user = await prisma.user.create({ data: { email: `ret-${uid()}@example.test` } });
  const rider = await prisma.riderProfile.create({ data: { userId: user.id } });
  const session = (data: object) => prisma.userSession.create({ data: { userId: user.id, lastSeenAt: OLD, ...data } });
  const event = (provider: string, processed: boolean, createdAt: Date, extra: object = {}) =>
    prisma.paymentWebhookEvent.create({ data: { provider, eventType: 'x', providerEventId: `${provider}:${uid()}`, rawPayload: { contact: 'x' }, processed, createdAt, ...extra } });
  const kyc = (type: 'AADHAAR' | 'DRIVING_LICENSE', submittedAt: Date) =>
    prisma.riderKycDocument.create({ data: { riderId: rider.id, type, fileUrl: 'private:x', numberEncrypted: 'blob', submittedAt, verifierResponse: { name: 'x' } } });
  const note = (createdAt: Date) => prisma.notificationLog.create({ data: { channel: 'SMS', to: 'x', body: 'x', createdAt } });
  const otp = (createdAt: Date) => prisma.otpToken.create({ data: { phone: 'x', codeHash: 'x', purpose: 'login', expiresAt: createdAt, createdAt } });
  const attempt = (updatedAt: Date, lockedUntil: Date | null = null) => prisma.otpAttempt.create({ data: { phone: 'x', updatedAt, lockedUntil } });
  const reset = (expiresAt: Date) => prisma.passwordResetToken.create({ data: { userId: user.id, tokenHash: uid(), expiresAt } });
  return {
    gone: {
      notificationLog: [await note(OLD)],
      userSession: [await session({}), await session({ client: 'rider-app', revokedAt: OLD }), await session({ client: 'kitchen-app' })],
      otpToken: [await otp(OLD)],
      otpAttempt: [await attempt(OLD)],
      passwordResetToken: [await reset(OLD)],
    },
    kept: {
      notificationLog: [await note(RECENT)],
      // A rider still signed in: lastSeenAt never moves for the app, so it looks old.
      userSession: [await session({ client: 'rider-app' }), await session({ lastSeenAt: RECENT }), await session({ revokedAt: RECENT })],
      otpToken: [await otp(RECENT)],
      otpAttempt: [await attempt(RECENT), await attempt(OLD, ago(-1))],
      passwordResetToken: [await reset(RECENT)],
    },
    cleared: [await event('razorpay', true, OLD), await event('razorpay', false, OLD, { deadLetteredAt: OLD }), await event('phonepe', false, OLD)],
    whole: [await event('razorpay', false, OLD), await event('razorpay', true, RECENT)],
    kycOld: await kyc('AADHAAR', ago(91)),
    kycNew: await kyc('DRIVING_LICENSE', ago(89)),
  };
}
type Seed = Awaited<ReturnType<typeof seed>>;

const left = async (rows: Seed['gone']) => {
  const out: Record<string, number> = {};
  for (const [model, list] of Object.entries(rows)) out[model] = await (prisma as any)[model].count({ where: { id: { in: list.map((r) => r.id) } } });
  return out;
};
const sizes = (rows: Seed['gone']) => Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, v.length]));
const payload = async (id: string) => (await prisma.paymentWebhookEvent.findUniqueOrThrow({ where: { id } })).rawPayload as Record<string, unknown>;
const due = async () => Object.fromEntries((await previewDataRetention()).map((r) => [r.key, r.due]));
const DUE = { messages: 1, sessions: 3, 'login-codes': 1, 'login-code-attempts': 1, 'password-resets': 1, 'gateway-messages': 3, 'kyc-replies': 1 };

beforeEach(async () => {
  await prisma.platformFlag.deleteMany({ where: { key: 'data-retention' } });
  // Leftovers of the previous test would change the counts.
  await prisma.notificationLog.deleteMany();
  await prisma.userSession.deleteMany();
  await prisma.otpToken.deleteMany();
  await prisma.otpAttempt.deleteMany();
  await prisma.passwordResetToken.deleteMany();
  await prisma.paymentWebhookEvent.deleteMany();
  await prisma.riderKycDocument.deleteMany();
});
afterAll(() => prisma.$disconnect());

describe('data retention', () => {
  it('is off by default: the daily job deletes nothing, the preview counts what is due', async () => {
    const s = await seed();
    expect(await dataRetentionEnabled()).toBe(false);
    expect(await due()).toEqual(DUE);
    expect((await runRetention()).personalData).toEqual({ enabled: false, done: {}, failed: [] });
    expect(await left(s.gone)).toEqual(sizes(s.gone));
    expect(await due()).toEqual(DUE);
  });

  it('once on, removes only what is due, leaves orders and payments, and is audited', async () => {
    const s = await seed();
    const acc = await makeAccount();
    await makeAttempt(acc, { createdAt: ago(3000) });
    await prisma.order.updateMany({ data: { placedAt: ago(3000), createdAt: ago(3000) } });
    await prisma.auditLog.create({ data: { action: 'old.row', entityType: 'Test', createdAt: ago(3000) } });
    const money = async () => [await prisma.order.count(), await prisma.payment.count(), await prisma.auditLog.count({ where: { action: 'old.row' } })];
    const before = await money();

    await setDataRetentionEnabled(true, 'admin');
    expect((await runRetention()).personalData).toEqual({ enabled: true, done: DUE, failed: [] });

    expect(Object.values(await left(s.gone)).every((n) => n === 0)).toBe(true);
    expect(await left(s.kept)).toEqual(sizes(s.kept));
    for (const e of s.cleared) expect(await payload(e.id)).toMatchObject({ redacted: true });
    for (const e of s.cleared) expect(await payload(e.id)).not.toHaveProperty('contact');
    for (const e of s.whole) expect(await payload(e.id)).toEqual({ contact: 'x' });
    expect(await prisma.riderKycDocument.findUnique({ where: { id: s.kycOld.id } })).toMatchObject({ verifierResponse: null, numberEncrypted: 'blob' });
    expect((await prisma.riderKycDocument.findUnique({ where: { id: s.kycNew.id } }))!.verifierResponse).toEqual({ name: 'x' });
    expect(await money()).toEqual(before);

    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'platform.data_retention.run' }, orderBy: { createdAt: 'desc' } });
    expect(log.after).toEqual({ done: DUE, failed: [] });
    // Nothing left to do the next day.
    expect(Object.values((await runDataRetention()).done).every((n) => n === 0)).toBe(true);
  });

  it('works through more rows than one batch holds', async () => {
    await prisma.notificationLog.createMany({ data: Array.from({ length: 7 }, () => ({ channel: 'SMS' as const, to: 'x', body: 'x', createdAt: OLD })) });
    await setDataRetentionEnabled(true, 'admin');
    expect((await runDataRetention(3)).done.messages).toBe(7);
  });

  it('stops when it is switched off', async () => {
    await seed();
    await setDataRetentionEnabled(true, 'admin');
    await setDataRetentionEnabled(false, 'admin');
    expect(await runDataRetention()).toEqual({ enabled: false, done: {}, failed: [] });
    expect(await due()).toEqual(DUE);
  });
});
