/**
 * Production never shows or logs a login code without DEMO_MODE=true, whatever
 * the stored setting or OTP_* variables say; a send nobody delivered is an
 * error; and one number has one counter however it is typed.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({
  prisma: {
    otpAttempt: { upsert: vi.fn(), update: vi.fn(), findUnique: vi.fn() },
    otpToken: { findFirst: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    user: { findFirst: vi.fn() },
    $transaction: vi.fn(async (ops: unknown[]) => Promise.all(ops)),
  },
  sms: vi.fn(),
  email: vi.fn(),
  settings: vi.fn(),
  stamp: vi.fn(),
  logs: [] as unknown[],
}));
vi.mock('@/server/db', () => ({ prisma: h.prisma }));
vi.mock('@/server/notifications', () => ({ notify: { sms: h.sms, whatsapp: vi.fn(), email: h.email } }));
vi.mock('@/server/log', () => {
  const w = (...a: unknown[]) => { h.logs.push(a); };
  return { log: { info: w, warn: w, error: w } };
});
vi.mock('argon2', () => ({ default: { hash: vi.fn(async () => 'hashed'), verify: vi.fn() } }));
vi.mock('@/server/2fa', () => ({ getPlatformSecurity: h.settings, setPlatformSecurity: vi.fn() }));
vi.mock('@/server/alerts', () => ({ checkAndStamp: h.stamp, recipientsForRestaurant: async () => ['ops@example.com'] }));

const PHONE = '+919999900001';
const load = async () => { vi.resetModules(); return import('@/server/otp'); };

beforeEach(() => {
  vi.clearAllMocks();
  h.logs.length = 0;
  for (const [k, v] of Object.entries({ NODE_ENV: 'production', DEMO_MODE: '', NOTIFIER_SMS: 'mock', NOTIFIER_WHATSAPP: '', OTP_DEMO_MODE: 'true', OTP_DEBUG_LOG: 'true', MSG91_AUTH_KEY: '', MSG91_AUTHKEY: '' })) vi.stubEnv(k, v);
  h.prisma.otpAttempt.upsert.mockResolvedValue({ id: 't', lockedUntil: null, attempts: 0 });
  h.prisma.otpAttempt.update.mockResolvedValue({});
  h.prisma.otpToken.findFirst.mockResolvedValue(null);
  h.prisma.otpToken.count.mockResolvedValue(0);
  h.prisma.otpToken.create.mockResolvedValue({ id: 'tok' });
  h.prisma.otpToken.updateMany.mockResolvedValue({ count: 0 });
  h.prisma.user.findFirst.mockResolvedValue(null);
  h.settings.mockResolvedValue({ otpMode: 'demo' });
  h.sms.mockResolvedValue({ ok: false });
});
afterEach(() => vi.unstubAllEnvs());

describe('production without DEMO_MODE', () => {
  it.each([
    ['settings say demo', () => h.settings.mockResolvedValue({ otpMode: 'demo' })],
    ['settings cannot be read', () => h.settings.mockRejectedValue(new Error('cannot decrypt'))],
  ])('%s: an undelivered code is an error, never shown or logged', async (_n, arrange) => {
    arrange();
    const { sendOtp, getOtpMode, OtpDeliveryError } = await load();
    expect(await getOtpMode()).toBe('production');
    await expect(sendOtp({ phone: PHONE })).rejects.toBeInstanceOf(OtpDeliveryError);
    const code = /\b\d{6}\b/.exec(h.sms.mock.calls[0][0].body)![0];
    expect(JSON.stringify(h.logs)).not.toContain(code);
    expect(JSON.stringify(h.logs)).not.toContain('9999900001');
  });

  it('a delivered code is reported as sent, without the code', async () => {
    h.sms.mockResolvedValue({ ok: true });
    const { sendOtp } = await load();
    expect(await sendOtp({ phone: PHONE })).toEqual({ ok: true });
  });

  it('MSG91 WhatsApp, which carries phone order links only, changes nothing for login codes', async () => {
    vi.stubEnv('NOTIFIER_WHATSAPP', 'msg91');
    vi.stubEnv('OTP_CHANNEL', '');
    h.sms.mockResolvedValue({ ok: true });
    const otp = await load(); // demo flags are on: a real login code provider would refuse to start here
    expect(otp.realOtpDeliveryConfigured()).toBe(false);
    expect(await otp.sendOtp({ phone: PHONE })).toEqual({ ok: true });
    expect(h.sms).toHaveBeenCalledTimes(1);
  });

  it('demo mode cannot be switched on; with DEMO_MODE=true it can', async () => {
    await expect((await load()).setOtpMode('demo')).rejects.toThrow(/demo/i);
    vi.stubEnv('DEMO_MODE', 'true');
    const r = await (await load()).sendOtp({ phone: PHONE });
    expect(r.devCode).toMatch(/^\d{6}$/);
  });
});

describe('limits', () => {
  beforeEach(() => h.sms.mockResolvedValue({ ok: true }));

  it.each(['9999900001', '99999 00001', '919999900001', '09999900001', '+91 99999-00001'])('"%s" shares the counter of the E.164 number', async (typed) => {
    const { sendOtp } = await load();
    await sendOtp({ phone: typed });
    expect(h.prisma.otpAttempt.upsert.mock.calls[0][0].where.id).toBe(`${PHONE}:LOGIN`);
    expect(h.prisma.otpToken.create.mock.calls[0][0].data.phone).toBe(PHONE);
  });

  it('refuses a number that is not an Indian mobile before writing anything', async () => {
    const { sendOtp, verifyOtp, OtpInvalidPhoneError } = await load();
    await expect(sendOtp({ phone: '12345678' })).rejects.toBeInstanceOf(OtpInvalidPhoneError);
    expect(await verifyOtp({ phone: '12345678', code: '123456' })).toBe(false);
    expect(h.prisma.otpAttempt.upsert).not.toHaveBeenCalled();
  });

  it('counts sends per IP by the time of each send', async () => {
    h.prisma.otpToken.count.mockImplementation(async ({ where }: any) => (where.ipAddress ? 40 : 0));
    const { sendOtp, OtpRateLimitedError } = await load();
    await expect(sendOtp({ phone: PHONE, ipAddress: '192.0.2.1' })).rejects.toBeInstanceOf(OtpRateLimitedError);
    const where = h.prisma.otpToken.count.mock.calls.map((c: any) => c[0].where).find((w: any) => w.ipAddress);
    expect(where).toEqual({ ipAddress: '192.0.2.1', createdAt: { gte: expect.any(Date) } });
  });

  it('counts an IPv6 /64 as one IP, and caps an IP at 100 codes a day', async () => {
    const day = Date.now() - 23 * 3600_000;
    h.prisma.otpToken.count.mockImplementation(async ({ where }: any) => (where.ipAddress && where.createdAt.gte.getTime() < day ? 100 : 0));
    const { sendOtp } = await load();
    await expect(sendOtp({ phone: PHONE, ipAddress: '2001:db8:1:2:aaaa::9' })).rejects.toThrow(/today/);
    const keys = h.prisma.otpToken.count.mock.calls.map((c: any) => c[0].where.ipAddress).filter(Boolean);
    expect(new Set(keys)).toEqual(new Set(['2001:db8:1:2::/64']));
  });

  it('a failed send is marked and left out of the site-wide budget only', async () => {
    h.sms.mockResolvedValue({ ok: false });
    const { sendOtp, OtpDeliveryError } = await load();
    await expect(sendOtp({ phone: PHONE, ipAddress: '192.0.2.1' })).rejects.toBeInstanceOf(OtpDeliveryError);
    expect(h.prisma.otpToken.update).toHaveBeenCalledWith({ where: { id: 'tok' }, data: { consumedAt: expect.any(Date), attempts: -1 } });
    const wheres = h.prisma.otpToken.count.mock.calls.map((c: any) => c[0].where);
    expect(wheres.filter((w: any) => !w.phone && !w.ipAddress)).toEqual([{ createdAt: { gte: expect.any(Date) }, attempts: { gte: 0 } }]);
    expect(wheres.filter((w: any) => w.phone || w.ipAddress).some((w: any) => 'attempts' in w)).toBe(false);
  });

  it('emails the super admins at half the daily budget, once per window', async () => {
    h.prisma.otpToken.count.mockImplementation(async ({ where }: any) => (where.phone ? 0 : 499));
    h.stamp.mockResolvedValueOnce({ skipped: false }).mockResolvedValue({ skipped: true });
    const { sendOtp } = await load();
    await sendOtp({ phone: PHONE });
    await sendOtp({ phone: PHONE });
    await vi.waitFor(() => expect(h.stamp).toHaveBeenCalledTimes(2));
    expect(h.email).toHaveBeenCalledTimes(1);
    expect(h.email.mock.calls[0][0].to).toBe('ops@example.com');
  });
});
