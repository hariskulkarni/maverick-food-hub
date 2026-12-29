/** D13: one approved template per SMS, unknown or unapproved messages are never sent, repeats are not piled up. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const h = vi.hoisted(() => ({ rows: [] as any[], fetch: vi.fn() }));
vi.mock('@/server/db', () => ({
  prisma: {
    notificationLog: {
      create: async ({ data }: any) => { h.rows.push(data); return data; },
      findFirst: async ({ where }: any) =>
        h.rows.find((r) => r.status === 'FAILED' && r.to === where.to && r.template === where.template && r.error === where.error && (where.body === undefined || r.body === where.body)) ?? null,
    },
  },
}));
vi.mock('@/server/log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/server/integrations', () => ({ getConfig: async () => null }));

import { notify } from '@/server/notifications';
import { SMS_TEMPLATES, resolveSmsTemplate } from '@/server/notifications/sms-templates';
import { formatSosSms } from '@/server/notify-templates';
import { buildAskMessage } from '@/server/reviews/acquisition';

const placed = "Flavrly: Order FH-1 received. We'll start cooking once accepted.";

beforeEach(() => {
  h.rows.length = 0;
  h.fetch.mockReset();
  vi.stubGlobal('fetch', h.fetch);
  vi.stubEnv('NODE_ENV', 'production');
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('resolveSmsTemplate', () => {
  it('reads the variables back out of the message', () => {
    vi.stubEnv('SMS_TEMPLATE_ORDER_STATUS', 'st1');
    expect(resolveSmsTemplate('order.ready', 'Flavrly: Order FH-1 — Ready for pickup.')).toEqual({ ok: true, id: 'st1', vars: { VAR1: 'FH-1', VAR2: 'Ready for pickup' } });
  });

  it('picks the text variant that matches', () => {
    vi.stubEnv('SMS_TEMPLATE_ORDER_PLACED', 'a');
    vi.stubEnv('SMS_TEMPLATE_ORDER_AWAITING_PAYMENT', 'b');
    expect(resolveSmsTemplate('order.placed', placed)).toMatchObject({ id: 'a' });
    expect(resolveSmsTemplate('order.placed', 'Flavrly: Order FH-1 is awaiting payment verification. Please do not pay again while confirmation is pending.')).toMatchObject({ id: 'b' });
  });

  it('matches the texts the app really builds', () => {
    const missing = (t: string, body: string) => {
      const r = resolveSmsTemplate(t, body);
      return r.ok ? '' : r.error;
    };
    const sos = { riderName: 'Test Rider', at: new Date(), lat: 12.9, lng: 77.6 };
    expect(missing('rider.sos.emergency_contact', formatSosSms(sos))).toContain('set SMS_TEMPLATE_RIDER_SOS_CONTACT)');
    expect(missing('rider.sos.emergency_contact', formatSosSms({ ...sos, lat: null }))).toContain('set SMS_TEMPLATE_RIDER_SOS_CONTACT_NO_LOCATION');
    const ask = { restaurantName: 'Test Kitchen', orderCode: 'FH-1', link: 'https://x.test/a', stop: 'https://x.test/s' };
    expect(missing('review.request', buildAskMessage({ ...ask, kind: 'ask' }).sms)).toContain('SMS_TEMPLATE_REVIEW_REQUEST');
    expect(missing('review.request.reminder', buildAskMessage({ ...ask, kind: 'reminder' }).sms)).toContain('SMS_TEMPLATE_REVIEW_REMINDER');
  });

  it('every row of the owner table matches the code', () => {
    const doc = readFileSync(join(process.cwd(), '../../docs/SMS-DLT-TEMPLATES.md'), 'utf8');
    for (const t of SMS_TEMPLATES) expect(doc).toContain(`${t.text.replace(/[\\|]/g, '\\$&')} | \`${t.env}\` |`);
    expect(new Set(SMS_TEMPLATES.map((t) => t.env)).size).toBe(SMS_TEMPLATES.length);
  });
});

describe('MSG91', () => {
  beforeEach(() => { vi.stubEnv('NOTIFIER_SMS', 'msg91'); vi.stubEnv('MSG91_AUTH_KEY', 'k'); vi.stubEnv('MSG91_DLT_TEMPLATE_ID', 'shared'); });

  it('skips and records a message with no approved template', async () => {
    expect((await notify.sms({ to: '+910000000000', body: placed, template: 'order.placed' })).ok).toBe(false);
    expect(h.fetch).not.toHaveBeenCalled();
    expect(h.rows).toEqual([expect.objectContaining({ status: 'FAILED', sentAt: null, error: expect.stringContaining('SMS_TEMPLATE_ORDER_PLACED') })]);
  });

  it('sends the message’s own template with its variables', async () => {
    vi.stubEnv('SMS_TEMPLATE_ORDER_PLACED', 'tpl-placed');
    h.fetch.mockResolvedValue(new Response(JSON.stringify({ type: 'success', message: 'req1' })));
    expect(await notify.sms({ to: '+910000000000', body: placed, template: 'order.placed' })).toMatchObject({ ok: true, providerId: 'req1' });
    const [url, init] = h.fetch.mock.calls[0];
    expect(url).toBe('https://control.msg91.com/api/v5/flow');
    expect(JSON.parse(init.body)).toEqual({ template_id: 'tpl-placed', short_url: '0', recipients: [{ mobiles: '910000000000', VAR1: 'FH-1' }] });
    expect(h.rows[0].status).toBe('SENT');
  });

  it('an error answer with HTTP 200 is not "sent"', async () => {
    vi.stubEnv('SMS_TEMPLATE_ORDER_PLACED', 'tpl-placed');
    h.fetch.mockResolvedValue(new Response(JSON.stringify({ type: 'error', message: 'bad template' })));
    expect((await notify.sms({ to: '+910000000000', body: placed, template: 'order.placed' })).ok).toBe(false);
    expect(h.rows[0]).toMatchObject({ status: 'FAILED', error: expect.stringContaining('bad template') });
  });
});

describe('no email provider', () => {
  it('records a repeating alert once, not once per attempt', async () => {
    vi.stubEnv('NOTIFIER_EMAIL', '');
    for (let i = 0; i < 5; i++) await notify.email({ to: 'ops@example.test', subject: 'Queue', body: `Backlog ${i}`, template: 'alert.obs' });
    expect(h.rows).toHaveLength(1);
    expect(h.rows[0].status).toBe('FAILED');
  });
});
