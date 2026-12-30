import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ signIn: vi.fn(), widget: { sendOtp: vi.fn(), retryOtp: vi.fn(), verifyOtp: vi.fn(), getWidgetData: vi.fn(), isCaptchaVerified: vi.fn() } }));
vi.mock('next-auth/react', () => ({ signIn: h.signIn }));

/** The page after MSG91's script has loaded. */
function stubWidget() {
  vi.stubGlobal('window', { initSendOTP: vi.fn(), ...h.widget });
  vi.stubGlobal('document', {});
}
async function load(widgetOn: boolean) {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_MSG91_WIDGET_ID', widgetOn ? 'w' : '');
  vi.stubEnv('NEXT_PUBLIC_MSG91_WIDGET_TOKEN', widgetOn ? 't' : '');
  return import('@/lib/login-code');
}
const reply = (body: unknown, status = 200) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));

beforeEach(() => { vi.clearAllMocks(); h.widget.getWidgetData.mockReturnValue({ otpLength: 4 }); stubWidget(); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });

describe('sendLoginCode', () => {
  it('uses the widget and its code length', async () => {
    const { sendLoginCode } = await load(true);
    reply({ testAccount: false });
    h.widget.sendOtp.mockImplementation((_id, ok) => ok({}));
    h.widget.getWidgetData.mockReturnValue({ otpLength: 4 });
    expect(await sendLoginCode('+919876543210')).toEqual({ via: 'widget', length: 4, devCode: null });
    expect(h.widget.sendOtp.mock.calls[0][0]).toBe('919876543210');
  });
  it('reports a refusal that arrives after a few seconds instead of "sent"', async () => {
    const { sendLoginCode } = await load(true);
    reply({ testAccount: false });
    vi.useFakeTimers();
    h.widget.sendOtp.mockImplementation((_id, _ok, bad) => { setTimeout(() => bad({ message: 'invalid request' }), 4000); });
    const r = expect(sendLoginCode('+919876543210')).rejects.toThrow('invalid request');
    await vi.advanceTimersByTimeAsync(4000);
    await r;
  });
  it('with the captcha on: waits for it to load, and a closed captcha is not "sent"', async () => {
    const { sendLoginCode } = await load(true);
    reply({ testAccount: false });
    vi.useFakeTimers();
    h.widget.getWidgetData.mockReturnValue({ otpLength: 4, captchaValidations: true });
    h.widget.isCaptchaVerified.mockReturnValue(false);
    h.widget.sendOtp.mockResolvedValue(undefined);
    const closed = expect(sendLoginCode('+919876543210')).rejects.toThrow('not a robot');
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.widget.sendOtp).not.toHaveBeenCalled();
    (window as unknown as { hcaptcha: object }).hcaptcha = {};
    await vi.advanceTimersByTimeAsync(200);
    await closed;
    h.widget.isCaptchaVerified.mockReturnValue(true);
    expect(await sendLoginCode('+919876543210')).toMatchObject({ via: 'widget', length: 4 });
  });
  it('offers WhatsApp only when the widget has it, and sends there', async () => {
    const { sendLoginCode, resendCodeOnWhatsApp } = await load(true);
    reply({ testAccount: false });
    h.widget.sendOtp.mockImplementation((_id, ok) => ok({}));
    expect((await sendLoginCode('+919876543210')).whatsapp).toBeUndefined();
    const channel = { value: '12', name: 'WHATSAPP' };
    h.widget.getWidgetData.mockReturnValue({ otpLength: 4, processes: [{ channel, processVia: { name: 'RETRY' } }] });
    expect((await sendLoginCode('+919876543210')).whatsapp).toBe('available');
    h.widget.retryOtp.mockImplementation((_c, ok) => ok({}));
    expect(await resendCodeOnWhatsApp()).toEqual({ via: 'widget', length: 4, devCode: null, whatsapp: 'sent' });
    expect(h.widget.retryOtp.mock.calls[0][0]).toBe('12');
    h.widget.retryOtp.mockImplementation((_c, _ok, bad) => bad({ message: 'limit reached' }));
    await expect(resendCodeOnWhatsApp()).rejects.toThrow('limit reached');
    vi.useFakeTimers();
    h.widget.retryOtp.mockResolvedValue(undefined);
    const silent = expect(resendCodeOnWhatsApp()).rejects.toThrow('on WhatsApp');
    await vi.advanceTimersByTimeAsync(20_000);
    await silent;
  });
  it('falls back to our server without the widget, and passes on its wait time', async () => {
    const { sendLoginCode } = await load(false);
    reply({ ok: true });
    expect(await sendLoginCode('+919876543210')).toEqual({ via: 'server', length: 6, devCode: null });
    reply({ error: 'Wait', retryAfter: 30 }, 429);
    await expect(sendLoginCode('+919876543210')).rejects.toMatchObject({ message: 'Wait', retryAfterSeconds: 30 });
  });
});

it('signInWithCode hands the widget token to the server', async () => {
  const { signInWithCode } = await load(true);
  h.widget.verifyOtp.mockImplementation((_c, ok) => ok({ message: 'jwt' }));
  h.signIn.mockResolvedValue({});
  expect(await signInWithCode('widget', '+919876543210', '1234')).toBeNull();
  expect(h.signIn).toHaveBeenCalledWith('msg91-widget', expect.objectContaining({ accessToken: 'jwt' }));
});
