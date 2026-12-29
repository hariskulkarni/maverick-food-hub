import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ scope: null as any, item: null as any, where: null as any, updates: [] as any[], lock: null as any }));
vi.mock('@/server/auth', () => ({ auth: async () => ({ user: { id: 'k', role: 'KITCHEN', name: 'Cook' } }) }));
vi.mock('@/server/tenancy', () => ({ accessibleOrderScope: async () => h.scope }));
vi.mock('@/server/novaryq/menu-master', () => ({ novaryqItemLock: async () => h.lock }));
vi.mock('@/server/alerts', () => ({ sendMenuToggleAlert: async () => ({}) }));
vi.mock('@/server/log', () => ({ log: { error: vi.fn() } }));
vi.mock('@/server/db', () => ({
  prisma: { menuItem: { findFirst: async ({ where }: any) => { h.where = where; return h.item; }, update: async (a: any) => { h.updates.push(a); } } },
}));

import { PATCH } from '@/app/api/kitchen/menu/[id]/route';

const patch = (body: unknown) => PATCH(new Request('http://x/', { method: 'PATCH', body: JSON.stringify(body) }) as any, { params: Promise.resolve({ id: 'i1' }) });
beforeEach(() => {
  h.scope = { branchIds: ['b1'] };
  h.item = { name: 'Dosa', isAvailable: true, branch: { name: 'Main', restaurant: { id: 'r1', name: 'Test' } } };
  h.updates.length = 0;
  h.lock = null;
});

describe('PATCH /api/kitchen/menu/[id]', () => {
  it('marks a dish of the caller’s own branches sold out', async () => {
    expect((await patch({ isAvailable: false })).status).toBe(200);
    expect(h.where).toEqual({ id: 'i1', branchId: { in: ['b1'] } });
    expect(h.updates).toEqual([{ where: { id: 'i1' }, data: { isAvailable: false } }]);
  });

  it('changes nothing else, and nothing outside the caller’s restaurants', async () => {
    expect((await patch({ isAvailable: false, price: 1 })).status).toBe(400);
    h.item = null;
    expect((await patch({ isAvailable: false })).status).toBe(404);
    h.scope = null;
    expect((await patch({ isAvailable: false })).status).toBe(401);
    expect(h.updates).toHaveLength(0);
  });

  it('respects the POS lock', async () => {
    h.lock = Response.json({}, { status: 409 });
    expect((await patch({ isAvailable: false })).status).toBe(409);
    expect(h.updates).toHaveLength(0);
  });
});
