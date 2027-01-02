/** Money steps of the staff app: payment keys go to the restaurant on the screen, a bonus is revoked once, and a refund names its order. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ save: vi.fn(), off: vi.fn(), grant: vi.fn(), revoke: vi.fn(), ledger: vi.fn(), order: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/server/auth', () => ({ auth: async () => ({ user: { id: 'u1', role: 'ADMIN' } }) }));
vi.mock('@/server/tenancy', () => ({ tenantAdminOrError: async () => ({ id: 'r1', name: 'Spice' }) }));
vi.mock('@/server/api-auth', () => ({ requireSuperAdminApi: async () => ({ user: { id: 's1', role: 'SUPER_ADMIN' } }) }));
vi.mock('@/server/integrations', () => ({ testAndSave: m.save, disconnect: m.off, getConfig: async () => null }));
vi.mock('@/server/alerts', () => ({ maskCredentials: () => ({}), sendIntegrationAlert: async () => {} }));
vi.mock('@/server/audit', () => ({ audit: async () => {} }));
vi.mock('@/server/db', () => {
  const db = {
    integrationCredential: { findUnique: async () => null }, order: { findUnique: m.order },
    signupBonusGrant: { findUnique: m.grant, updateMany: m.revoke }, signupBonusLedger: { create: m.ledger },
  };
  return { prisma: { ...db, $transaction: (f: (tx: unknown) => unknown) => f(db) } };
});

import { NextRequest } from 'next/server';
import { DELETE as disconnect, PUT as saveKeys } from '@/app/api/admin/integrations/[provider]/route';
import { GET as refundPlan } from '@/app/api/app/admin/platform/orders/[id]/refund/route';
import { POST as revoke } from '@/app/api/platform/signup-bonus/grants/[id]/revoke/route';

const keys = (method: string, query: string) => new NextRequest(`http://localhost/x${query}`, { method, body: method === 'PUT' ? JSON.stringify({ config: { keyId: 'rzp_test_x', keySecret: 'x', webhookSecret: 'x' } }) : undefined });
const provider = { params: Promise.resolve({ provider: 'RAZORPAY' }) };
const id = { params: Promise.resolve({ id: 'x1' }) };

beforeEach(() => { vi.clearAllMocks(); m.save.mockResolvedValue({ ok: true }); });

describe('money steps of the staff app', () => {
  it('changes payment keys only for the restaurant that the page was opened for', async () => {
    expect((await saveKeys(keys('PUT', '?restaurantId=r2'), provider)).status).toBe(409);
    expect((await disconnect(keys('DELETE', '?restaurantId=r2'), provider)).status).toBe(409);
    expect(m.save).not.toHaveBeenCalled();
    expect(m.off).not.toHaveBeenCalled();
    for (const q of ['', '?restaurantId=', '?restaurantId=r1']) expect((await saveKeys(keys('PUT', q), provider)).status).toBe(200);
    expect(m.save).toHaveBeenCalledTimes(3);
  });

  it('writes one ledger row when two people revoke the same bonus', async () => {
    m.grant.mockResolvedValue({ id: 'x1', revokedAt: null, totalAmount: 100, usedAmount: 40 });
    m.revoke.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    const post = () => revoke(new NextRequest('http://localhost/x', { method: 'POST', body: JSON.stringify({ reason: 'Two accounts' }) }), id);
    expect([(await post()).status, (await post()).status]).toEqual([200, 409]);
    expect(m.ledger).toHaveBeenCalledTimes(1);
  });

  it('tells the refund page which order and restaurant it is', async () => {
    m.order.mockResolvedValue({ id: 'x1', code: 'AB12', status: 'DELIVERED', total: 250, walletApplied: 0, paymentMethod: 'COD', branch: { restaurant: { name: 'Spice' } }, codCollection: null, payments: [], refunds: [] });
    expect(await (await refundPlan(new NextRequest('http://localhost/x'), id)).json()).toMatchObject({ code: 'AB12', restaurantName: 'Spice' });
  });
});
