/** One more try for a mail the server put off; never for one it may already have. */
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { describe, it, expect, vi, afterEach } from 'vitest';
import nodemailer from 'nodemailer';

vi.mock('@/server/db', () => ({ prisma: { notificationLog: { create: async () => ({}), findFirst: async () => null } } }));
import { notify } from '@/server/notifications';

type Step = 'greeting' | 'MAIL' | 'RCPT' | 'DATA' | 'text';
/** What the first connection does at one step: an answer, or null to drop the line. Later connections accept everything. */
type Fault = { at: Step; answer: string | null; always?: boolean };

let server: net.Server | undefined;
afterEach(() => { server?.close(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

async function sendWith(fault: Fault) {
  let connections = 0;
  let accepted = 0;
  server = net.createServer((socket) => {
    const faulty = ++connections === 1 || fault.always;
    let inText = false;
    socket.on('error', () => {});
    const reply = (step: Step | null, ok: string) => {
      if (faulty && step === fault.at) return fault.answer === null ? socket.destroy() : socket.write(`${fault.answer}\r\n`);
      if (step === 'DATA') inText = true;
      if (step === 'text') accepted++;
      return socket.write(`${ok}\r\n`);
    };
    reply('greeting', '220 test');
    let buf = '';
    socket.on('data', (d) => {
      buf += d;
      for (let i = buf.indexOf('\r\n'); i >= 0; i = buf.indexOf('\r\n')) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (inText) { if (line === '.') { inText = false; reply('text', '250 queued'); } continue; }
        const step = (['MAIL', 'RCPT', 'DATA'] as const).find((c) => line.startsWith(c)) ?? null;
        reply(step, step === 'DATA' ? '354 go' : '250 ok');
      }
    });
  });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  vi.stubEnv('NOTIFIER_EMAIL', 'smtp');
  vi.stubEnv('SMTP_HOST', '127.0.0.1');
  vi.stubEnv('SMTP_PORT', String((server.address() as AddressInfo).port));
  vi.stubEnv('SMTP_USER', 'u');
  vi.stubEnv('SMTP_PASS', 'x');
  vi.stubEnv('SMTP_FROM', 'a@example.com');
  const { ok } = await notify.email({ to: 'b@example.com', body: 'hello' });
  return { ok, connections, accepted };
}

describe('SMTP retry', () => {
  it.each<[string, Fault]>([
    ['a dropped line before the greeting', { at: 'greeting', answer: null }],
    ['a dropped line at the sender', { at: 'MAIL', answer: null }],
    ['a 4xx for the recipient', { at: 'RCPT', answer: '451 later' }],
    ['a 4xx for the finished text', { at: 'text', answer: '452 later' }],
  ])('tries again after %s', async (_n, fault) => {
    expect(await sendWith(fault)).toEqual({ ok: true, connections: 2, accepted: 1 });
  });
  it('gives up after the second try', async () => {
    expect(await sendWith({ at: 'RCPT', answer: '451 later', always: true })).toEqual({ ok: false, connections: 2, accepted: 0 });
  });
  it.each<[string, Fault]>([
    ['a refusal', { at: 'RCPT', answer: '553 sender not allowed' }],
    ['a dropped line after the text was sent', { at: 'text', answer: null }],
  ])('does not try again after %s', async (_n, fault) => {
    expect(await sendWith(fault)).toEqual({ ok: false, connections: 1, accepted: 0 });
  });
  it('insists on TLS on port 587', async () => {
    const create = vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ use() {}, sendMail: async () => ({ messageId: 'm' }) } as any);
    vi.stubEnv('NOTIFIER_EMAIL', 'smtp');
    vi.stubEnv('SMTP_HOST', 'mail.example.com');
    vi.stubEnv('SMTP_PORT', '587');
    expect((await notify.email({ to: 'b@example.com', body: 'hello' })).ok).toBe(true);
    expect(create.mock.calls[0][0]).toMatchObject({ requireTLS: true, secure: false });
  });
});
