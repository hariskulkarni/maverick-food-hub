import { afterEach, beforeEach, expect, it, vi } from 'vitest';

type Ask = { signal: AbortSignal; give: (code: string) => void };
let asked: Ask[] = [];
beforeEach(() => {
  asked = [];
  vi.resetModules();
  vi.stubGlobal('window', { OTPCredential: class {} });
  vi.stubGlobal('navigator', { credentials: { get: ({ signal }: { signal: AbortSignal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('AbortError')));
    asked.push({ signal, give: (code) => resolve({ code }) });
  }) } });
});
afterEach(() => vi.unstubAllGlobals());

it('keeps a code that arrived before the code screen opened', async () => {
  const sms = await import('@/lib/sms-code');
  sms.listenForSmsCode();
  asked[0]!.give('622381');
  const l = sms.smsCodeListening()!;
  expect(asked).toHaveLength(1);
  expect(await l.code).toBe('622381');
});

it('sending again drops the first wait, and a used code is not offered twice', async () => {
  const sms = await import('@/lib/sms-code');
  const first = sms.listenForSmsCode()!;
  const second = sms.listenForSmsCode()!;
  expect(asked[0]!.signal.aborted).toBe(true);
  expect(await first.code).toBeNull();
  sms.smsCodeTaken(second);
  expect(sms.smsCodeListening()).not.toBe(second);
});

it('does nothing where the browser cannot read messages', async () => {
  vi.stubGlobal('window', {});
  const sms = await import('@/lib/sms-code');
  expect(sms.smsCodeListening()).toBeNull();
});
