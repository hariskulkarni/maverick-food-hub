/** Bulk edit and bulk add: who may write where, and which bodies are refused, before anything is written. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const branches: Record<string, string> = { bA: 'A', bA2: 'A', bB: 'B' }; // branchId -> restaurantId
const categories: Record<string, string> = { cA: 'bA', cA2: 'bA2', cB: 'bB' }; // categoryId -> branchId
const items: Record<string, string> = { iA: 'bA', iB: 'bB' }; // itemId -> branchId
const writes: any[] = [];
const h = vi.hoisted(() => ({ gate: null as Response | null, createError: null as unknown }));

vi.mock('@/server/api-auth', () => ({ requireRestaurantAdminApi: async () => h.gate ?? { user: { id: 'u1', role: 'ADMIN' } } }));
vi.mock('@/server/tenancy', () => ({ requireRestaurant: async () => ({ id: 'A', name: 'A' }) }));
vi.mock('@/server/alerts', () => ({ sendMenuToggleAlert: async () => {} }));
vi.mock('@/server/audit', () => ({ audit: async () => {} }));
vi.mock('@/server/novaryq/menu-master', () => ({ novaryqItemLock: async () => null }));
vi.mock('@/server/menu-history', () => ({ menuAction: async (_: unknown, run: any) => run((await import('@/server/db')).prisma) }));
vi.mock('@/server/db', () => {
  const owned = (where: any) => where.id.in.filter((id: string) => branches[items[id]] === where.branch.restaurantId);
  const prisma: any = {
    $transaction: async (fn: any) => fn(prisma),
    $queryRaw: async () => [],
    $executeRaw: async () => { writes.push('price'); return 1; },
    branch: { findFirst: async ({ where }: any) => (branches[where.id] === where.restaurantId ? { id: where.id } : null) },
    category: {
      findFirst: async ({ where }: any) => {
        const b = categories[where.id];
        const ok = where.branchId ? b === where.branchId : b && branches[b] === where.branch.restaurantId;
        return ok ? { id: where.id, branchId: b } : null;
      },
    },
    menuItem: {
      count: async ({ where }: any) => owned(where).length,
      findMany: async ({ where }: any) => (where.id
        ? owned(where).map((id: string) => ({ id, name: 'Dosa', price: 100, isAvailable: true, branchId: items[id], branch: { id: items[id], name: 'B' }, variants: [] }))
        : [{ name: 'Dosa', slug: 'dosa', categoryId: 'cA', sortOrder: 4 }]),
      updateMany: async ({ data }: any) => { writes.push(data); return { count: 1 }; },
      createMany: async ({ data }: any) => { if (h.createError) throw h.createError; writes.push(...data); return { count: data.length }; },
    },
  };
  return { prisma };
});

import { POST as bulkEdit } from '@/app/api/admin/menu/items/bulk/route';
import { POST as bulkAdd } from '@/app/api/admin/menu/items/bulk-add/route';

const req = (body: unknown) => ({ json: async () => body }) as any;
const edit = (patch: unknown, ids: string[] = ['iA']) => bulkEdit(req({ ids, patch }));
const dish = { name: 'Idli', price: 60, isVeg: true };
const add = (over: object = {}) => bulkAdd(req({ branchId: 'bA', categoryId: 'cA', items: [dish], ...over }));

beforeEach(() => { writes.length = 0; h.gate = null; h.createError = null; });

describe('bulk edit', () => {
  it('needs a restaurant admin', async () => {
    h.gate = new Response(null, { status: 401 });
    expect((await edit({ isVeg: true })).status).toBe(401);
    expect((await add()).status).toBe(401);
    expect(writes).toEqual([]);
  });

  it('refuses another restaurant item, and a category that is foreign or in another branch', async () => {
    expect((await edit({ isVeg: true }, ['iA', 'iB'])).status).toBe(403);
    for (const categoryId of ['cB', 'cA2', 'nope']) {
      const r = await edit({ categoryId, price: { mode: 'set', value: 5 } });
      expect(r.status, categoryId).toBe(404);
      expect(await r.json()).toEqual({ error: 'Category not found.', reason: 'not_found' });
    }
    expect(writes).toEqual([]);
  });

  it.each([
    {}, { name: 'x' }, { spicyLevel: 4 }, { spicyLevel: 1.5 }, { prepTimeMin: 0 }, { prepTimeMin: 181 },
    { price: 5 }, { price: { mode: 'half', value: 1 } }, { price: { mode: 'set', value: -1 } },
    { price: { mode: 'percent', value: -101 } }, { price: { mode: 'percent', value: 1001 } },
    { price: { mode: 'add', value: Infinity } }, { price: { mode: 'add', value: 1, roundTo: 2 } },
    { price: { mode: 'add', value: 1, extra: 1 } }, { price: { mode: 'add', value: -101 } },
    { price: { mode: 'add', value: 99_999_999 } }, // over Decimal(10,2)
  ])('refuses %j', async (patch) => {
    expect((await edit(patch)).status).toBe(400);
    expect(writes).toEqual([]);
  });

  it('caps ids at 2000 and counts a repeated id once', async () => {
    expect((await edit({ isVeg: true }, Array.from({ length: 2001 }, (_, i) => `i${i}`))).status).toBe(400);
    const r = await edit({ isVeg: false, spicyLevel: 2, prepTimeMin: 30, categoryId: 'cA' }, ['iA', 'iA']);
    expect(await r.json()).toEqual({ count: 1, sizes: 0 });
    expect(writes).toEqual([{ isVeg: false, spicyLevel: 2, prepTimeMin: 30, categoryId: 'cA' }]);
  });
});

describe('bulk add', () => {
  it('refuses a foreign branch and a category outside the branch', async () => {
    expect((await add({ branchId: 'bB', categoryId: 'cB' })).status).toBe(404);
    expect((await add({ categoryId: 'cB' })).status).toBe(404);
    expect((await add({ categoryId: 'cA2' })).status).toBe(404);
    expect(writes).toEqual([]);
  });

  it.each([
    [[]], [Array.from({ length: 101 }, (_, i) => ({ ...dish, name: `D${i}` }))], [[{ ...dish, name: '  ' }]],
    [[{ ...dish, name: 'x'.repeat(121) }]], [[{ ...dish, price: -1 }]], [[{ ...dish, price: 100_000_000 }]],
    [[{ name: 'Idli', price: 60 }]], [[{ ...dish, description: 'x'.repeat(501) }]], [[{ ...dish, slug: 'x' }]],
  ])('refuses a bad list (case %#)', async (list) => {
    expect((await add({ items: list })).status).toBe(400);
    expect(writes).toEqual([]);
  });

  it('a clash with a dish added meanwhile is a 409', async () => {
    h.createError = Object.assign(new Error('unique'), { code: 'P2002' });
    const r = await add();
    expect(r.status).toBe(409);
    expect((await r.json()).duplicates).toEqual([]);
  });
});
