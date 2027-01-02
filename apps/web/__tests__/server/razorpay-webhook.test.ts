/** Razorpay webhook door: who gets in and what is stored. Processing is covered on Postgres in tests/db/rzp-core.test.ts. */
import crypto from 'node:crypto';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('@/server/log', () => ({ log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/server/payments/razorpay-creds', () => ({
  TEST_OWNER: 'test_',
  RAZORPAY_PLATFORM_OWNER: 'platform',
  razorpayOwnerById: async (id: string) => (id === 'r1' ? { ownerId: 'r1', creds: {}, webhookSecrets: ['now', 'before'], mode: 'test' } : null),
}));
vi.mock('@/server/payments/razorpay-reconcile', () => ({}));
vi.mock('@/server/db', () => ({ prisma: { paymentWebhookEvent: { create: h.create }, $queryRaw: async () => [] } }));

import { POST } from '@/app/api/payments/rzp/webhook/[credentialId]/route';

const body = JSON.stringify({
  event: 'payment.captured',
  payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1', status: 'captured', amount: 100, currency: 'INR', vpa: 'a@upi', contact: '+919999999999', email: 'a@b.test', card: { last4: '1111' } } } },
});
const post = (owner: string, secret: string | null) =>
  POST(
    new Request('http://x', {
      method: 'POST',
      body,
      headers: { 'x-razorpay-event-id': 'evt_1', ...(secret ? { 'x-razorpay-signature': crypto.createHmac('sha256', secret).update(body).digest('hex') } : {}) },
    }),
    { params: Promise.resolve({ credentialId: owner }) },
  );

beforeEach(() => {
  h.create.mockReset();
  h.create.mockResolvedValue({ id: 'e1' });
});

describe('Razorpay webhook', () => {
  it.each([['r1', 'wrong'], ['r1', null], ['nobody', 'now']])('refuses %s signed with %s and stores nothing', async (owner, secret) => {
    expect((await post(owner, secret)).status).toBe(400);
    expect(h.create).not.toHaveBeenCalled();
  });
  it.each(['now', 'before'])('accepts the current and the previous secret (%s)', async (secret) => {
    expect((await post('r1', secret)).status).toBe(200);
    expect(h.create.mock.calls[0][0].data).toMatchObject({ provider: 'razorpay', providerEventId: 'rzp:r1:evt_1', restaurantId: 'r1' });
  });
  it.each(['r1', 'test_r1'])('stops reading an oversized body early (%s)', async (owner) => {
    let sent = 0;
    const endless = new ReadableStream({ pull(c) { if (++sent > 100) c.close(); else c.enqueue(new Uint8Array(64 * 1024)); } });
    const req = new Request('http://x', { method: 'POST', body: endless, headers: { 'x-razorpay-signature': 'x' }, duplex: 'half' } as RequestInit);
    expect((await POST(req, { params: Promise.resolve({ credentialId: owner }) })).status).toBe(400);
    expect(sent).toBeLessThan(10);
  });
  it('stores no customer or card details', async () => {
    await post('r1', 'now');
    expect(JSON.stringify(h.create.mock.calls[0][0])).not.toMatch(/upi|9999|a@b|1111/);
  });
});
