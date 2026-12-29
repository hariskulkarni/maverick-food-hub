import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ find: vi.fn(), update: vi.fn() }));
vi.mock('@/server/db', () => ({ prisma: { codCollection: { findUnique: m.find, update: m.update } } }));
vi.mock('@/server/auth', () => ({ auth: async () => ({ user: { id: 'sa', role: 'SUPER_ADMIN' } }) }));
vi.mock('@/server/audit', () => ({ audit: vi.fn() }));

import { POST } from '@/app/api/platform/cod/[id]/reconcile/route';

const call = () => POST(new Request('http://x', { method: 'POST', body: '{}' }) as never, { params: Promise.resolve({ id: 'c1' }) });
const row = (riderType: string) => ({ id: 'c1', status: 'COLLECTED', amountCollected: 500, amountToCollect: 500, notes: null, rider: { riderType } });

describe('reconcile COD cash', () => {
  beforeEach(() => { vi.clearAllMocks(); m.update.mockResolvedValue({ id: 'c1', status: 'RECONCILED' }); });

  it("refuses a restaurant's own rider: settlement would pay the restaurant cash it already has", async () => {
    m.find.mockResolvedValue(row('DEDICATED'));
    expect((await call()).status).toBe(409);
    expect(m.update).not.toHaveBeenCalled();
  });

  it('still reconciles a Flavrly rider', async () => {
    m.find.mockResolvedValue(row('FLEET'));
    expect((await call()).status).toBe(200);
    expect(m.update).toHaveBeenCalledOnce();
  });
});
