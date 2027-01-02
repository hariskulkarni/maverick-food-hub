/** Rider codes through MSG91's login box: what is sent, what is stored, what signs in, and no false "sent". */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({
  prisma: {
    otpAttempt: { upsert: vi.fn(), update: vi.fn(), findUnique: vi.fn() },
    otpToken: { findFirst: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), aggregate: vi.fn() },
    user: { findFirst: vi.fn() },
    $transaction: vi.fn(async (ops: unknown[]) => Promise.all(ops)),
  },
  fetch: vi.fn(),
  sms: vi.fn(),
}));
vi.mock('@/server/db', () => ({ prisma: h.prisma }));
vi.mock('@/server/notifications', () => ({ notify: { sms: h.sms, whatsapp: vi.fn(), email: vi.fn() } }));
vi.mock('@/server/log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('argon2', () => ({ default: { hash: vi.fn(async () => 'hashed'), verify: vi.fn(async () => false) } }));
vi.mock('@/server/2fa', () => ({ getPlatformSecurity: vi.fn(async () => ({})), setPlatformSecurity: vi.fn() }));

const PHONE = '+919999900001';
const load = async () => { vi.resetModules(); return import('@/server/otp'); };
const answers = (...bodies: unknown[]) => { for (const b of bodies) h.fetch.mockResolvedValueOnce(new Response(JSON.stringify(b))); };
const sent = (n: number) => ({ url: String(h.fetch.mock.calls[n][0]), body: JSON.parse(h.fetch.mock.calls[n][1].body) });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', h.fetch);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  for (const [k, v] of Object.entries({ NODE_ENV: 'production', DEMO_MODE: '', NOTIFIER_SMS: 'mock', NOTIFIER_WHATSAPP: '', OTP_DEMO_MODE: '', OTP_DEBUG_LOG: '', MSG91_AUTH_KEY: 'k', MSG91_AUTHKEY: '', MSG91_TEMPLATE_ID: '', MSG91_DLT_TEMPLATE_ID: '', MSG91_SERVER_WIDGET_ID: 'box' })) vi.stubEnv(k, v);
  h.prisma.$transaction.mockImplementation(async (ops: unknown[]) => Promise.all(ops));
  h.prisma.otpAttempt.upsert.mockResolvedValue({ id: 't', lockedUntil: null, attempts: 0 });
  h.prisma.otpToken.count.mockResolvedValue(0);
  h.prisma.otpToken.aggregate.mockResolvedValue({ _sum: { attempts: 0 } });
  h.prisma.otpToken.create.mockResolvedValue({ id: 'row' });
  h.prisma.otpToken.updateMany.mockResolvedValue({ count: 1 });
  h.sms.mockResolvedValue({ ok: false });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('sending', () => {
  it('asks the login box for a 4-digit code and keeps its request id', async () => {
    answers({ type: 'success', message: 'req1' });
    expect(await (await load()).sendOtp({ phone: PHONE, digits: 4 })).toEqual({ ok: true });
    expect(sent(0)).toEqual({ url: 'https://control.msg91.com/api/v5/widget/sendOtp', body: { widgetId: 'box', identifier: '919999900001' } });
    expect(h.fetch.mock.calls[0][1].headers.authkey).toBe('k');
    expect(h.prisma.otpToken.update).toHaveBeenCalledWith({ where: { id: 'row' }, data: { codeHash: 'msg91-widget:req1' } });
  });

  it.each([
    ['refused', () => answers({ type: 'error', message: 'captcha' })],
    ['not reachable', () => { h.fetch.mockRejectedValueOnce(new Error('down')); }],
  ])('%s: an error, and the row does not count as a text sent', async (_n, arrange) => {
    arrange();
    const { sendOtp, OtpDeliveryError } = await load();
    await expect(sendOtp({ phone: PHONE, digits: 4 })).rejects.toBeInstanceOf(OtpDeliveryError);
    expect(h.prisma.otpToken.update.mock.calls.at(-1)![0].data.attempts).toBe(-1);
  });

  it('without the login box and without a template nothing is reported as sent, for any number', async () => {
    vi.stubEnv('MSG91_SERVER_WIDGET_ID', '');
    const { sendOtp, otpSendConfigured, OtpDeliveryError } = await load();
    await expect(sendOtp({ phone: PHONE, digits: 4 })).rejects.toBeInstanceOf(OtpDeliveryError);
    expect(h.fetch).not.toHaveBeenCalled();
    expect(otpSendConfigured()).toBe(false);
  });
});

describe('checking', () => {
  beforeEach(() => h.prisma.otpToken.findFirst.mockResolvedValue({ id: 'row', codeHash: 'msg91-widget:req1' }));

  it('signs in when MSG91 confirms the code for this number', async () => {
    answers({ type: 'success', message: 'jwt' }, { type: 'success', message: '919999900001' });
    expect(await (await load()).verifyOtp({ phone: PHONE, code: '1234' })).toBe(true);
    expect(sent(0).body).toMatchObject({ reqId: 'req1', otp: '1234' });
  });

  it.each([
    ['a wrong code', [{ type: 'error', message: 'invalid otp' }]],
    ['a code of another number', [{ type: 'success', message: 'jwt' }, { type: 'success', message: '919999900002' }]],
    ['a confirmation MSG91 does not recognise', [{ type: 'success', message: 'jwt' }, { type: 'error', message: 'bad' }]],
  ])('refuses %s', async (_n, bodies) => {
    answers(...bodies);
    expect(await (await load()).verifyOtp({ phone: PHONE, code: '1234' })).toBe(false);
  });

  it('asks MSG91 nothing once the guesses are used up', async () => {
    h.prisma.otpToken.updateMany.mockResolvedValue({ count: 0 });
    expect(await (await load()).verifyOtp({ phone: PHONE, code: '1234' })).toBe(false);
    expect(h.fetch).not.toHaveBeenCalled();
  });
});
