/**
 * Real Postgres: the clean start before go-live. Fills EVERY table, then checks that the preview changes nothing, that
 * apply refuses when it must, that orders, customers and riders are gone without a trace, that the rest is the same
 * row for row, and that people can register and order again.
 */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Prisma } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.INTEGRATION_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
  process.env.NEXTAUTH_SECRET ??= 'fake-secret-for-tests';
});
vi.mock('@/server/auth', () => ({ auth: vi.fn(async () => null) }));
vi.mock('@/server/realtime', () => ({ publish: vi.fn() }));
vi.mock('@/server/notifications', () => ({ notify: { sms: vi.fn(async () => undefined), email: vi.fn(async () => ({ ok: true })) } }));
vi.mock('@/server/push/milestones', () => ({ pushOrderMilestone: vi.fn(async () => undefined) }));
vi.mock('@/server/push/staff-orders', () => ({ pushNewOrderToStaff: vi.fn(async () => undefined) }));
vi.mock('@/server/rider-push', () => ({ notifyRidersOfNewOrder: vi.fn(async () => undefined) }));
vi.mock('@/server/batch-dispatch', () => ({ maybeOfferAsBatch: vi.fn(async () => undefined) }));
vi.mock('@/server/operating-hours', () => ({ isBranchOpenAt: () => ({ isOpen: true, label: 'Open' }), isScheduledTimeInsideOpenWindow: () => true }));

import { applyCleanStart, CLEAN_START, previewCleanStart } from '@/server/clean-start';
import { firstOrderUsed } from '@/server/offers';
import { placeOrder } from '@/server/orders';
import { saveRazorpayKeys } from '@/server/payments/razorpay-creds';
import { riderTokenActive } from '@/server/rider-auth';
import { isSessionActive } from '@/server/sessions';
import { POST as webhookRoute } from '@/app/api/payments/rzp/webhook/[credentialId]/route';
import { mappedAddress, prisma, uid } from './fixtures';
import { signedEvent, startFakeRazorpay, type FakeRazorpay } from './rzp-fake';

const models = Prisma.dmmf.datamodel.models;
const db = prisma as unknown as Record<string, { create(a: object): Promise<Record<string, unknown>>; findFirst(a?: object): Promise<Record<string, unknown> | null> }>;
const client = (model: string) => db[model[0]!.toLowerCase() + model.slice(1)]!;
const PHONE = '+919812345670', RIDER_PHONE = '+919812345671', NAME = 'Zarina Cleanstart';
const made: Record<string, Record<string, unknown>> = {};
let rzp: FakeRazorpay, home: string, listDir: string, customer: string, rider: string, staff: string, won: string, hook: string;

/** One row in every table, parents first. The customer and the rider own what people can own. */
async function fill() {
  const id = uid();
  for (const k of Object.keys(made)) delete made[k];
  staff = (await prisma.user.create({ data: { role: 'ADMIN', name: 'Owner', email: `cs-${id}@test.invalid` } })).id;
  customer = (await prisma.user.create({ data: { role: 'CUSTOMER', name: NAME, phone: PHONE, email: `zarina-${id}@test.invalid` } })).id;
  rider = (await prisma.user.create({ data: { role: 'RIDER', name: NAME, phone: RIDER_PHONE } })).id;
  won = (await prisma.offer.create({ data: { name: 'Won in a challenge', type: 'FIRST_ORDER' } })).id;
  made.User = { id: customer };
  const own: Record<string, object> = {
    Order: { status: 'DELIVERED', total: 300, subtotal: 300, paymentMethod: 'RAZORPAY', customerNotes: NAME, createdAt: new Date(Date.now() - 3 * 86_400_000) },
    Payment: { status: 'CAPTURED', method: 'RAZORPAY', amount: 300, providerName: 'razorpay', gatewayPaymentId: `pay_${id}`, providerRef: `order_${id}`, gatewayKeyId: null, createdAt: new Date(Date.now() - 3 * 86_400_000) },
    Refund: { status: 'PENDING', destination: 'ORIGINAL_PAYMENT', amount: 100 },
    Wallet: { balance: 25 },
    Coupon: { usedCount: 3 }, Offer: { usedCount: 5, isActive: false }, ChallengeReward: { offerId: won }, Challenge: { totalIssued: 2 }, FreebieRule: { totalGranted: 4 }, QrCode: { scanCount: 9, orderCount: 1 },
    Restaurant: { ownerUserId: staff, status: 'ACTIVE' }, Brand: { ownerUserId: staff }, RestaurantUser: { userId: staff, role: 'ADMIN' }, BranchUser: { userId: staff, role: 'KITCHEN' },
    ApprovalRequest: { requestedById: staff, reviewedById: null }, RiderProfile: { userId: rider, totalEarnings: 10 }, InventoryMovement: { refOrderId: 'x' },
    OtpToken: { phone: PHONE }, OtpAttempt: { phone: RIDER_PHONE }, Referral: { referredId: null }, AlertDebounce: { entityType: 'Order' },
    Branch: { latitude: 12.9, longitude: 77.6, taxRatePct: 0 }, MenuItem: { price: 300, isAvailable: true }, SignupBonusConfig: { isActive: false }, DeliveryZone: { isActive: false }, HappyHourRule: { isActive: false },
    Reservation: { depositPaid: true, depositPaymentRef: `pay_d${id}`, depositAmount: 50, status: 'COMPLETED' },
    PgBankTransaction: { bankReference: id.toUpperCase() },
    BugReport: { userId: customer, message: NAME, screenshotRef: 'private:bug-reports/a.jpg' }, GoogleReview: { matchConfidence: 1 },
  };
  let todo = models.filter((m) => m.name !== 'User');
  while (todo.length) {
    const later: typeof todo = [];
    for (const m of todo) {
      const fixed = (own[m.name] ?? {}) as Record<string, unknown>;
      const links = m.fields.filter((f) => f.relationFromFields?.length);
      const waits = links.some((f) => f.type !== m.name && !(f.relationFromFields![0]! in fixed) && !made[f.type]);
      if (waits) { later.push(m); continue; }
      const data: Record<string, unknown> = {};
      for (const f of m.fields) {
        if (f.kind === 'object' || f.name in fixed) continue;
        const link = links.find((l) => l.relationFromFields![0] === f.name);
        if (link) { if (link.type !== m.name) data[f.name] = made[link.type]!.id; continue; }
        // Ids without a foreign key
        if (f.type === 'String' && !f.isList && /^(order|matchedOrder|trigger.*Order|lastOrder)Id$/.test(f.name)) { data[f.name] = made.Order?.id ?? `o-${id}`; continue; }
        if (f.name === 'customerId' || f.name === 'userId') { data[f.name] = customer; continue; }
        if (f.name === 'riderId') { data[f.name] = made.RiderProfile?.id ?? `r-${id}`; continue; }
        if (f.name === 'restaurantId') { data[f.name] = made.Restaurant?.id ?? `s-${id}`; continue; }
        if (!f.isRequired || f.hasDefaultValue || f.isUpdatedAt || f.isList) continue;
        data[f.name] = f.kind === 'enum' ? Prisma.dmmf.datamodel.enums.find((e) => e.name === f.type)!.values[0]!.name
          : f.type === 'String' ? `${f.name}-${id}` : f.type === 'DateTime' ? new Date() : f.type === 'Json' ? {} : f.type === 'Boolean' ? false : 1;
      }
      try {
        made[m.name] = await client(m.name).create({ data: { ...data, ...fixed } });
      } catch (e) {
        const row = (e as { code?: string }).code === 'P2002' ? await client(m.name).findFirst() : null; // one-row tables of an earlier test
        if (!row) throw new Error(`${m.name}: ${(e as Error).message.slice(-600)}`);
        made[m.name] = row;
      }
    }
    if (later.length === todo.length) throw new Error(`cannot fill ${later.map((m) => m.name)}`);
    todo = later;
  }
  const secret = { keyId: `rzp_test_${id}`, secret: `s-${id}` };
  rzp.addKey(secret.keyId, secret.secret);
  hook = `w-${id}`;
  await saveRazorpayKeys(made.Restaurant!.id as string, { keyId: secret.keyId, keySecret: secret.secret, webhookSecret: hook }, {});
  // What a member of staff owns
  await prisma.userSession.create({ data: { id: `staff-${id}`, userId: staff } });
  await prisma.user.update({ where: { id: staff }, data: { currentSessionId: `staff-${id}` } });
  await prisma.user.update({ where: { id: customer }, data: { currentSessionId: made.UserSession!.id as string } });
  await prisma.restaurantUser.create({ data: { role: 'ADMIN', restaurant: { connect: { id: made.Restaurant!.id as string } }, user: { create: { id: `both-${id}`, role: 'CUSTOMER', walletAccount: { create: { balance: 5 } } } } } });
  await prisma.address.create({ data: { userId: staff, line1: 'staff', city: 'y', postalCode: '1' } });
  for (const f of ['public/uploads/feedback/c/1.jpg', 'public/uploads/delivery-photos/o/1.jpg', 'public/uploads/menu-items/1.jpg', 'private-uploads/rider-kyc/r/1.pdf', 'private-uploads/bug-reports/a.jpg', 'private-uploads/app-releases/1.apk']) {
    await fs.mkdir(path.dirname(path.join(home, f)), { recursive: true });
    await fs.writeFile(path.join(home, f), 'x');
    await fs.utimes(path.join(home, f), new Date(0), new Date(0));
  }
}
const there = (f: string) => fs.access(path.join(home, f)).then(() => true, () => false);

/** Every row of every table as text. */
async function dump() {
  const out: Record<string, string[]> = {};
  for (const { name } of models) out[name] = (await prisma.$queryRawUnsafe<{ r: string }[]>(`SELECT t::text AS r FROM "${name}" t ORDER BY 1`)).map((x) => x.r);
  return out;
}
const backupAt = (minutesAgo: number, ok = true) => {
  const value = { ok, at: new Date(Date.now() - minutesAgo * 60_000).toISOString() };
  return prisma.platformFlag.upsert({ where: { key: 'last-backup' }, create: { key: 'last-backup', value }, update: { value } });
};
const webhook = (event: string, payload: Record<string, unknown>) => {
  const { body, headers } = signedEvent(event, payload, hook);
  return webhookRoute(new Request('http://x', { method: 'POST', body, headers }), { params: Promise.resolve({ credentialId: made.Restaurant!.id as string }) });
};

/** Primary keys of every table. Other test files use the same database, so the rows made here go at the end. */
const keyOf = (m: (typeof models)[number]) => `concat_ws('|', ${(m.primaryKey?.fields ?? m.fields.filter((f) => f.isId).map((f) => f.name)).map((f) => `"${f}"`).join(', ')})`;
const old: Record<string, string[]> = {};

const cwd = process.cwd();
beforeAll(async () => {
  for (const m of models) old[m.name] = (await prisma.$queryRawUnsafe<{ k: string }[]>(`SELECT ${keyOf(m)} AS k FROM "${m.name}"`)).map((r) => r.k);
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'clean-start-'));
  listDir = path.join(home, 'backups');
  delete process.env.PRIVATE_UPLOADS_DIR;
  process.chdir(home); // files are looked up from the working folder
  rzp = await startFakeRazorpay();
});
afterAll(async () => {
  process.chdir(cwd);
  await rzp.close();
  await prisma.platformFlag.deleteMany({ where: { key: 'last-backup' } });
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL session_replication_role = replica`; // no order between tables, no append-only trigger
    for (const m of models) await tx.$executeRawUnsafe(`DELETE FROM "${m.name}" WHERE NOT (${keyOf(m)} = ANY($1::text[]))`, old[m.name]);
  }, { timeout: 60_000 });
  await fs.rm(home, { recursive: true, force: true });
  await prisma.$disconnect();
});

it('has a decision for every table', () => {
  expect(Object.keys(CLEAN_START).sort()).toEqual(models.map((m) => m.name).sort());
});

describe('clean start', () => {
  it('preview changes nothing, apply refuses when it must, then removes exactly the trading data', async () => {
    await fill();
    await backupAt(90);
    const before = await dump();
    for (const { name } of models) expect(before[name]!.length, `${name} has a row`).toBeGreaterThan(0);

    const p = await previewCleanStart();
    const { AuditLog: audits, ...same } = await dump();
    const { AuditLog: old, ...rest } = before;
    expect(same).toEqual(rest);
    expect(audits!.length).toBe(old!.length + 1);
    expect(p).toMatchObject({ files: 3, expect: p.orders + p.customers + p.riders });
    expect(p.paidOrders).toBeGreaterThan(0);
    const logged = await prisma.auditLog.findFirstOrThrow({ where: { action: 'golive.clean.preview' }, orderBy: { createdAt: 'desc' } });
    expect(logged.after).toMatchObject({ expect: p.expect, paidOrders: p.paidOrders, customers: p.customers, riders: p.riders });
    expect(JSON.stringify(logged.after)).not.toMatch(/Zarina|98123456/);

    const go = { expect: p.expect, listDir, includeRecentPaid: true };
    await expect(applyCleanStart(go)).rejects.toThrow('No successful backup');
    await backupAt(5, false);
    await expect(applyCleanStart(go)).rejects.toThrow('No successful backup');
    await backupAt(5);
    await expect(applyCleanStart({ ...go, expect: p.expect + 1 })).rejects.toThrow('Nothing was changed');
    // An active order paid an hour ago
    const now = { createdAt: new Date(Date.now() - 3_600_000) };
    await prisma.order.update({ where: { id: made.Order!.id as string }, data: { status: 'PREPARING', ...now } });
    await expect(applyCleanStart({ ...go, includeRecentPaid: false })).rejects.toThrow('--include-recent-paid');
    expect((await dump()).OrderItem).toEqual(before.OrderItem);
    expect(await there('public/uploads/feedback/c/1.jpg')).toBe(true);

    const beforeApply = await dump();
    const r = await applyCleanStart(go);
    const after = await dump();
    for (const [table, rule] of Object.entries(CLEAN_START)) {
      if (rule === 'keep') {
        if (table !== 'AuditLog') expect(after[table], table).toEqual(beforeApply[table]);
      } else if (rule.remove === 'true') expect(after[table], table).toEqual([]);
      if (table !== 'AuditLog') expect(after[table]!.join('\n'), table).not.toMatch(new RegExp([NAME, '98123456', customer, rider, made.Order!.id, made.RiderProfile!.id].join('|')));
    }
    expect(after.AuditLog).toEqual(expect.arrayContaining(beforeApply.AuditLog!));
    // Staff keep what is theirs
    expect(await prisma.user.count({ where: { id: { in: [customer, rider] } } })).toBe(0);
    expect(after.User!.length).toBe(beforeApply.User!.length - p.customers - p.riders);
    expect(beforeApply.User).toEqual(expect.arrayContaining(after.User!));
    expect(after.User!.filter((u) => u.startsWith(`(${staff},`))).toHaveLength(1);
    expect(await prisma.address.count({ where: { userId: staff } })).toBe(1);
    expect(await prisma.user.findMany({ where: { id: { startsWith: 'both-' } }, select: { role: true, walletAccount: true } })).toEqual([{ role: 'CUSTOMER', walletAccount: null }]);
    const get = (m: string) => client(m).findFirst({ where: { id: made[m]!.id } } as object);
    expect(await get('Coupon')).toEqual({ ...made.Coupon, usedCount: 0 });
    expect(await get('Offer')).toEqual({ ...made.Offer, usedCount: 0 });
    expect(await prisma.offer.findUnique({ where: { id: won } })).toBeNull();
    expect(await get('Challenge')).toEqual({ ...made.Challenge, totalIssued: 0 });
    expect(await get('FreebieRule')).toEqual({ ...made.FreebieRule, totalGranted: 0 });
    expect(await get('QrCode')).toEqual({ ...made.QrCode, scanCount: 0, orderCount: 0 });
    expect(await get('GoogleReview')).toMatchObject({ matchedOrderId: null });

    // Files
    for (const f of ['public/uploads/feedback/c/1.jpg', 'public/uploads/delivery-photos/o/1.jpg', 'private-uploads/rider-kyc/r/1.pdf', 'private-uploads/bug-reports/a.jpg']) expect(await there(f), f).toBe(false);
    for (const f of ['public/uploads/menu-items/1.jpg', 'private-uploads/app-releases/1.apk']) expect(await there(f), f).toBe(true);
    expect(r).toMatchObject({ files: 4, filesLeft: 0 });
    // The owner's list
    const csv = await fs.readFile(r.list!, 'utf8');
    expect(csv).toContain(`"${made.Order!.code}","PREPARING","razorpay","${made.Payment!.gatewayPaymentId}","300.00","0"`);
    expect(csv).toContain(String(made.Reservation!.code));
    expect(csv).not.toMatch(/Zarina|98123456/);
    expect((await fs.stat(r.list!)).mode & 0o777).toBe(0o600);

    // Open sessions end, staff stay signed in
    const exp = Math.floor(Date.now() / 1000) + 60;
    expect(await isSessionActive(customer, made.UserSession!.id as string)).toBe(false);
    expect(await riderTokenActive({ userId: rider, sid: 'gone', iat: 0, exp, legacy: false }, null)).toBe(false);
    expect(await isSessionActive(staff, (await prisma.user.findUniqueOrThrow({ where: { id: staff } })).currentSessionId)).toBe(true);

    // A late message from Razorpay is accepted once and does nothing
    const pay = { id: made.Payment!.gatewayPaymentId, order_id: made.Payment!.providerRef, status: 'captured', amount: 30000, currency: 'INR' };
    const refund = { id: 'rfnd_x', payment_id: pay.id, status: 'processed', amount: 30000, currency: 'INR' };
    for (const [event, payload] of [['payment.captured', { payment: { entity: pay } }], ['refund.processed', { refund: { entity: refund } }]] as const) expect((await webhook(event, payload)).status).toBe(200);
    expect(await prisma.paymentWebhookEvent.findMany({ select: { processed: true, error: true } })).toEqual([0, 1].map(() => ({ processed: true, error: 'Not a Flavrly payment' })));
    expect(await prisma.payment.count()).toBe(0);

    // The same people can start again
    const again = await prisma.user.create({ data: { role: 'CUSTOMER', phone: PHONE, phoneVerifiedAt: new Date() } });
    expect(await firstOrderUsed(prisma, again.id)).toBe(false);
    const placed = await placeOrder({
      branchId: made.Branch!.id, customerId: again.id, items: [{ menuItemId: made.MenuItem!.id, quantity: 1 }], paymentMethod: 'COD', fulfillmentType: 'DELIVERY', addressId: await mappedAddress(again.id),
    } as never);
    expect(await prisma.order.findMany({ select: { id: true, customerId: true } })).toEqual([{ id: placed.order.id, customerId: again.id }]);
    await prisma.user.create({ data: { role: 'RIDER', phone: RIDER_PHONE, riderProfile: { create: {} } } });
    expect((await previewCleanStart()).expect).toBe(3);
  });

  it('can keep the orders really paid through Razorpay, without the person', async () => {
    await backupAt(1);
    await applyCleanStart({ expect: (await previewCleanStart()).expect, listDir, includeRecentPaid: true });
    await fill();
    const cash = await prisma.order.create({ data: { code: `CS-${uid()}`, branchId: made.Branch!.id as string, customerId: customer, status: 'DELIVERED', subtotal: 1, total: 1, paymentMethod: 'COD' } });
    const other = await prisma.order.create({ data: { code: `CS-${uid()}`, branchId: made.Branch!.id as string, customerId: customer, status: 'DELIVERED', subtotal: 1, total: 1, paymentMethod: 'PHONEPE', payments: { create: { method: 'PHONEPE', status: 'CAPTURED', amount: 1, providerName: 'phonepe', gatewayPaymentId: `pp-${uid()}` } } } });
    const p = await previewCleanStart({ keepPaidRecords: true });
    expect(p).toMatchObject({ orders: 2, keptOrders: 1, paidOrders: 2, customers: 1, riders: 1, expect: 4 });
    await applyCleanStart({ expect: 4, listDir, keepPaidRecords: true });

    expect(await prisma.order.findMany({ select: { id: true } })).toEqual([{ id: made.Order!.id }]);
    expect(await prisma.order.count({ where: { id: { in: [cash.id, other.id] } } })).toBe(0);
    for (const t of ['Payment', 'Refund', 'OrderItem', 'PgPaymentAttempt', 'PgFinancialEvent', 'PgBankTransaction']) expect(await client(t).findFirst(), t).not.toBeNull();
    expect(await prisma.user.findUnique({ where: { id: customer } })).toMatchObject({ name: 'Deleted account', phone: null, email: null });
    expect(await prisma.user.findUnique({ where: { id: rider } })).toBeNull();
    expect(await prisma.address.count({ where: { userId: customer } })).toBe(0);
    for (const [table, rows] of Object.entries(await dump())) if (table !== 'AuditLog') expect(rows.join('\n'), table).not.toMatch(/Zarina|98123456/);
  });
});
