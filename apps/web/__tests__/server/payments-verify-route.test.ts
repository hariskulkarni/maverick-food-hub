/**
 * C3 — /api/payments/verify must be authenticated, owner-scoped, and must never
 * walk a payment backwards or mark an indeterminate result as FAILED.
 */
import crypto from 'node:crypto';
import { describe, it, expect, vi, beforeEach } from 'vitest';

let session: any = null;
let order: any = null;
let payment: any = null;
let verifyResult: any = { ok: true, status: 'CAPTURED' };
let providerName = 'phonepe';

vi.mock('@/server/http/rate-limit', () => ({ rateLimit: async () => ({ ok: true }) }));
vi.mock('@/server/auth', () => ({ auth: async () => session }));
vi.mock('@/server/payments', () => ({
  paymentProvider: async () => { throw new Error('asked the current gateway'); },
  isPhonePePayment: (n?: string | null) => n === 'phonepe'
}));
// A PhonePe payment is verified at PhonePe even when the restaurant's gateway is another one.
vi.mock('@/server/payments/phonepe', () => ({
  resolvePhonePeConfig: async () => ({}),
  phonepeProvider: () => ({ verifyPayment: async () => verifyResult })
}));
vi.mock('@/server/db', () => ({
  prisma: {
    order: { findUnique: async () => order },
    payment: {
      findFirst: async () => payment,
      updateMany: async ({ where, data }: any) => {
        const want = where.status;
        let match = false;
        if (want && typeof want === 'object' && Array.isArray(want.in)) match = want.in.includes(payment.status);
        else match = payment.status === want;
        if (match) {
          Object.assign(payment, data);
          return { count: 1 };
        }
        return { count: 0 };
      }
    }
  }
}));

const rec = vi.hoisted(() => ({ reconcile: vi.fn(), release: vi.fn() }));
vi.mock('@/server/payments/razorpay-creds', () => ({
  razorpayKeySecrets: async () => ['new-secret', 'old-secret'],
  resolveRazorpayForPayment: async () => null
}));
vi.mock('@/server/payments/razorpay-reconcile', () => ({ reconcileRazorpayPayment: rec.reconcile, CLOSED_STATUSES: [] }));
vi.mock('@/server/payments/reconcile', () => ({ reconcileRazorpayPayment: rec.reconcile, releaseOrderAfterCapture: rec.release }));

import { POST } from '@/app/api/payments/verify/route';

const post = (signature = 'sig') =>
  POST(
    new Request('http://x/api/payments/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderId: 'o1', providerOrderId: 'po1', providerPaymentId: 'pp1', signature })
    }) as any
  );

beforeEach(() => {
  session = { user: { id: 'cust1' } };
  order = { customerId: 'cust1', branch: { restaurantId: 'r1' } };
  payment = { id: 'pay1', status: 'PENDING', providerName, providerData: {} };
  verifyResult = { ok: true, status: 'CAPTURED' };
});

describe('C3: payment verify route', () => {
  it('rejects an unauthenticated request (401)', async () => {
    session = null;
    const res = await post();
    expect(res.status).toBe(401);
  });

  it('rejects a non-owner (404)', async () => {
    order = { customerId: 'someone-else', branch: { restaurantId: 'r1' } };
    const res = await post();
    expect(res.status).toBe(404);
  });

  it('leaves the payment PENDING on an UNKNOWN (indeterminate) result', async () => {
    verifyResult = { ok: false, status: 'UNKNOWN', error: 'gateway unreachable' };
    const res = await post();
    expect(res.status).toBe(202);
    expect(payment.status).toBe('PENDING'); // never FAILED
  });

  it('cannot move an already-CAPTURED payment to FAILED', async () => {
    payment = { id: 'pay1', status: 'CAPTURED', providerName: 'phonepe', providerData: {} };
    verifyResult = { ok: false, status: 'FAILED', error: 'declined' };
    const res = await post();
    expect(res.status).toBe(400);
    expect(payment.status).toBe('CAPTURED'); // precondition kept it
  });

  it('captures a PENDING payment and preserves providerRef for PhonePe', async () => {
    payment = { id: 'pay1', status: 'PENDING', providerName: 'phonepe', amount: 300, providerData: {}, providerRef: 'merchant-order-1' };
    verifyResult = { ok: true, status: 'CAPTURED', amount: 300 };
    const res = await post();
    expect(res.status).toBe(200);
    expect(payment.status).toBe('CAPTURED');
    expect(payment.providerRef).toBe('merchant-order-1'); // not overwritten with pp1
  });
});

it.each([{ amount: 1 }, {}])('PhonePe reports another amount or none (%j): not captured', async (reported) => {
  payment = { id: 'pay1', orderId: 'o1', status: 'PENDING', providerName: 'phonepe', amount: 300, providerData: {}, providerRef: 'm-1' };
  verifyResult = { ok: true, status: 'CAPTURED', ...reported };
  expect((await post()).status).toBe(202);
  expect(payment.status).toBe('PENDING');
});

describe('Flavrly PG payments are never captured by browser verify', () => {
  it('409 and payment untouched for providerName youpi', async () => {
    payment = { id: 'pay1', status: 'PENDING', providerName: 'youpi', providerData: {} };
    const res = await post();
    expect(res.status).toBe(409);
    expect(payment.status).toBe('PENDING');
  });

  it('P0-4: a PhonePe verify capture releases the PAYMENT_PENDING order', async () => {
    rec.release.mockClear();
    payment = { id: 'pay1', orderId: 'o1', status: 'PENDING', providerName: 'phonepe', amount: 300, providerData: {}, providerRef: 'm-1' };
    verifyResult = { ok: true, status: 'CAPTURED', amount: 300 };
    await post();
    expect(rec.release).toHaveBeenCalledWith('o1', expect.stringContaining('captured'));
  });
});

it.each(['', 'not json', '{}', '{"orderId":1}'])('malformed body %j: 400, not a crash', async (body) => {
  const res = await POST(new Request('http://x/api/payments/verify', { method: 'POST', body }) as any);
  expect(res.status).toBe(400);
});

describe('Razorpay: the signature only opens the door, Razorpay itself is asked', () => {
  const sign = (secret: string) => crypto.createHmac('sha256', secret).update('po1|pp1').digest('hex');
  beforeEach(() => {
    rec.reconcile.mockReset();
    payment = { id: 'pay1', orderId: 'o1', status: 'PENDING', providerName: 'razorpay', credentialOwnerId: 'r1', providerData: {} };
  });

  it('forged signature: 400, Razorpay not asked, row untouched', async () => {
    const res = await post(sign('someone-else'));
    expect(res.status).toBe(400);
    expect(rec.reconcile).not.toHaveBeenCalled();
    expect(payment.status).toBe('PENDING');
  });
  it('signed with the key from before a rotation: accepted', async () => {
    rec.reconcile.mockResolvedValue({ state: 'CAPTURED' });
    const res = await post(sign('old-secret'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(rec.reconcile).toHaveBeenCalledWith('pay1', 'checkout');
  });
  it.each(['PENDING', 'UNPAID', 'UNKNOWN'])('valid signature but Razorpay says %s: 202, never paid, never failed', async (state) => {
    rec.reconcile.mockResolvedValue({ state });
    const res = await post(sign('new-secret'));
    expect(res.status).toBe(202);
    expect((await res.json()).ok).toBe(false);
    expect(payment.status).toBe('PENDING');
  });
});
