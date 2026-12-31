/** The phone order link by MSG91 WhatsApp: the documented request, no secrets in errors, and never a login code. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ create: vi.fn(async (_: { data: Record<string, unknown> }) => ({})), logs: [] as unknown[] }));
vi.mock('@/server/db', () => ({ prisma: { notificationLog: { create: h.create, findFirst: vi.fn(async () => null) } } }));
vi.mock('@/server/integrations', () => ({ getConfig: vi.fn(async () => null) }));
vi.mock('@/server/observability/hooks', () => ({ recordNotifyOutcome: vi.fn() }));
vi.mock('@/server/log', () => { const w = (...a: unknown[]) => { h.logs.push(a); }; return { log: { info: w, warn: w, error: w } }; });

import { notify, phoneOrderSenders } from '@/server/notifications';

const TOKEN = 'SampleOnlySampleOnlySampleOnly12';
const send = () => notify.whatsapp({
  to: '+919999900001', body: `Pay: https://x.test/pay?t=${TOKEN} now`, template: 'phone-order.pay',
  whatsappTemplate: { name: 'phone_order_pay', params: ['Spice Garden', 'ORD-1', '450', '7:45 pm'], buttonSuffix: TOKEN },
});
const fetched = vi.fn();
const answer = (body: unknown, status = 200) => fetched.mockResolvedValue(Response.json(body, { status }));

beforeEach(() => {
  h.create.mockClear();
  h.logs.length = 0;
  fetched.mockReset();
  vi.stubGlobal('fetch', fetched);
  for (const [k, v] of Object.entries({ NODE_ENV: 'production', NOTIFIER_WHATSAPP: 'msg91', NOTIFIER_SMS: '', SMS_PROVIDER: '', MSG91_AUTH_KEY: 'test-auth', MSG91_WHATSAPP_NUMBER: '+91 90000 00000', WHATSAPP_TEMPLATE_PHONE_ORDER_PAY: 'phone_order_pay' })) vi.stubEnv(k, v);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('MSG91 WhatsApp', () => {
  it('sends the template as documented, with the link secret in the button', async () => {
    answer({ status: 'success', hasError: false, errors: null, request_id: 'r1' });
    expect(phoneOrderSenders().whatsapp).toBe(true);
    expect(await send()).toEqual({ ok: true, providerId: 'r1' });
    const [url, init] = fetched.mock.calls[0]!;
    expect(url).toBe('https://control.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/');
    expect(init.headers.authkey).toBe('test-auth');
    expect(JSON.parse(init.body)).toEqual({
      integrated_number: '919000000000',
      content_type: 'template',
      payload: {
        messaging_product: 'whatsapp', type: 'template',
        template: {
          name: 'phone_order_pay', language: { code: 'en', policy: 'deterministic' },
          to_and_components: [{ to: ['919999900001'], components: {
            body_1: { type: 'text', value: 'Spice Garden' }, body_2: { type: 'text', value: 'ORD-1' }, body_3: { type: 'text', value: '450' }, body_4: { type: 'text', value: '7:45 pm' },
            button_1: { subtype: 'url', type: 'text', value: TOKEN },
          } }],
        },
      },
    });
    expect(JSON.stringify(h.create.mock.calls)).not.toContain(TOKEN);
  });

  it('a refusal, a 200 with an error, and no answer are failures that give nothing away', async () => {
    const echo = { status: 'fail', hasError: true, errors: `919999900001 ${TOKEN} test-auth not approved` };
    for (const arrange of [() => answer(echo, 400), () => answer(echo), () => fetched.mockRejectedValue(new Error('919999900001'))]) {
      arrange();
      const r = await send();
      expect(r.ok).toBe(false);
      for (const secret of ['9999900001', TOKEN, 'test-auth']) expect(JSON.stringify([r.error, h.logs])).not.toContain(secret);
    }
  });

  it('sends nothing else: no login code, no plain text, nothing without its settings', async () => {
    expect((await notify.whatsapp({ to: '+919999900001', body: 'Your verification code is 123456.', template: 'otp.login', meta: { otpCode: '123456' } })).ok).toBe(false);
    expect((await notify.whatsapp({ to: '+919999900001', body: 'Hello' })).ok).toBe(false);
    for (const name of ['MSG91_WHATSAPP_NUMBER', 'MSG91_AUTH_KEY', 'WHATSAPP_TEMPLATE_PHONE_ORDER_PAY']) {
      vi.stubEnv(name, '');
      expect([name, phoneOrderSenders().whatsapp]).toEqual([name, false]);
      vi.stubEnv(name, 'x1');
    }
    expect(fetched).not.toHaveBeenCalled();
  });
});
