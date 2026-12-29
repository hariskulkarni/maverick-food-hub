/** Every restaurant-typed mail host is connected to at the address that was checked, never looked up twice. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  lookup: vi.fn(),
  transport: vi.fn((..._a: any[]) => ({ verify: async () => true, sendMail: async () => ({ messageId: 'm' }) })),
}));
vi.mock('node:dns/promises', () => ({ lookup: h.lookup, default: { lookup: h.lookup } }));
vi.mock('nodemailer', () => ({ default: { createTransport: h.transport } }));

import { PROVIDERS } from '@/server/integrations/providers';
import { sendZohoSmtp } from '@/server/notifications/smtp-zoho';
import { sendBrevoSmtp } from '@/server/notifications/smtp-brevo';

const config = { host: 'mail.example.com', port: '587', username: 'u', password: 'x', fromEmail: 'a@example.com' };
const mail = { to: 'b@example.com', body: 'x' };
const paths: [string, () => Promise<{ ok: boolean }>][] = [
  ['SMTP test', () => PROVIDERS.SMTP.test(config)],
  ['Zoho test', () => PROVIDERS.ZOHO_SMTP.test(config)],
  ['Brevo test', () => PROVIDERS.BREVO_SMTP.test(config)],
  ['Zoho send', () => sendZohoSmtp(config, mail)],
  ['Brevo send', () => sendBrevoSmtp(config, mail)],
];

beforeEach(() => { h.lookup.mockReset(); h.transport.mockClear(); });

describe.each(paths)('%s', (_name, run) => {
  it('connects to the checked address and still verifies the certificate name', async () => {
    h.lookup.mockResolvedValue([{ address: '8.8.8.8', family: 4 }]);
    expect((await run()).ok).toBe(true);
    expect(h.transport.mock.calls[0][0]).toMatchObject({ host: '8.8.8.8', tls: { servername: 'mail.example.com' } });
    expect(h.lookup).toHaveBeenCalledTimes(1);
  });
  it('refuses an internal address', async () => {
    h.lookup.mockResolvedValue([{ address: '127.0.0.1', family: 4 }]);
    expect((await run()).ok).toBe(false);
    expect(h.transport).not.toHaveBeenCalled();
  });
});
