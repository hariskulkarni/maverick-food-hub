/** The staff app's menu route: who gets in, whose menu is read, and its shape. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({
  user: null as null | { id: string; role: string },
  calls: [] as { model: string; op: string; args: any }[],
  rows: {} as Record<string, any>,
  master: { on: false, allowPriceOverride: false },
}));
vi.mock('@/server/auth', () => ({ auth: async () => (h.user ? { user: h.user } : null) }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock('@/server/novaryq/menu-master', () => ({ menuMasterState: async () => h.master }));
vi.mock('@/server/db', () => ({
  prisma: new Proxy({}, {
    get: (_t, model: string) => new Proxy({}, {
      get: (_m, op: string) => async (args: any) => {
        h.calls.push({ model, op, args });
        return h.rows[`${model}.${op}`] ?? (op === 'findMany' ? [] : null);
      },
    }),
  }),
}));

import { GET } from '@/app/api/app/admin/menu/route';

const ask = (q = '') => GET(new NextRequest(`http://x/api/app/admin/menu${q}`));
const as = (role: string | null, member = role) => {
  h.user = role ? { id: 'u1', role } : null;
  const restaurant = { id: 'mine', name: 'Mine', status: 'ACTIVE', approvedAt: new Date(), parentId: null, ownerUserId: 'owner', slug: 'mine', children: [], branches: [] };
  h.rows['restaurantUser.findMany'] = role ? [{ restaurantId: 'mine', role: member, restaurant }] : [];
};
const dish = (over: object) => ({
  id: 'd1', categoryId: 'c1', name: 'Paneer Tikka', description: null, price: '180.00', isVeg: true, spicyLevel: 1, prepTimeMin: 20, imageUrl: null,
  isAvailable: true, isPopular: false, isRecommended: false, variants: [], modifierGroups: [], branchId: 'b1', createdAt: new Date(), ...over,
});

beforeEach(() => {
  h.calls.length = 0;
  h.rows = {
    'branch.findMany': [{ id: 'b1', name: 'Main' }, { id: 'b2', name: 'Second' }],
    'category.findMany': [{ id: 'c1', name: 'Starters', imageUrl: null, sortOrder: 0, isActive: true, scheduleEnabled: true, availabilities: [] }],
  };
  h.master = { on: false, allowPriceOverride: false };
  as('ADMIN');
});

describe('GET /api/app/admin/menu', () => {
  it('refuses everyone but an admin of the restaurant, before any menu is read', async () => {
    as(null);
    expect((await ask()).status).toBe(401);
    for (const role of ['KITCHEN', 'RIDER', 'CUSTOMER', 'SUPER_ADMIN', 'ADMIN_ASSIST']) {
      as(role);
      expect((await ask()).status, role).toBe(403);
    }
    as('ADMIN', 'KITCHEN');
    expect((await ask()).status).toBe(403);
    expect(h.calls.filter((c) => ['branch', 'category', 'menuItem'].includes(c.model))).toEqual([]);
  });

  it('does not open a branch of another restaurant', async () => {
    const r = await ask('?branch=theirs');
    expect(r.status).toBe(404);
    expect(h.calls.find((c) => c.model === 'branch')?.args.where).toEqual({ restaurantId: 'mine' });
    expect(JSON.stringify(await r.json())).not.toContain('Starters');
  });

  it('sends the menu of the chosen branch, never to be cached', async () => {
    h.rows['menuItem.findMany'] = [
      dish({ variants: [{ id: 'v1', name: 'Full', price: '300.00' }], modifierGroups: [{ required: false, minSelect: 0, options: [] }] }),
      dish({ id: 'd2', name: 'Chicken 65', price: '0.00' }),
    ];
    const r = await ask('?branch=b2');
    expect(r.status).toBe(200);
    expect(r.headers.get('Cache-Control')).toBe('no-store');
    expect(h.calls.find((c) => c.model === 'menuItem')?.args.where).toEqual({ branchId: 'b2' });
    const body = await r.json();
    expect(body).toMatchObject({ branchId: 'b2', novaryq: null, categories: [{ id: 'c1', status: 'no_schedule_rows', hours: [] }] });
    expect(body.dishes).toMatchObject([
      { id: 'd1', price: 180, variants: [{ id: 'v1', name: 'Full', price: 300 }], addonGroups: 1, priced: true, wrongMark: null, locked: false },
      { id: 'd2', price: 0, priced: false, wrongMark: 'name' },
    ]);
    expect(body.dishes[0]).not.toHaveProperty('branchId');
  });

  it('says which dishes Novaryq manages', async () => {
    h.master = { on: true, allowPriceOverride: true };
    h.rows['menuItem.findMany'] = [dish({}), dish({ id: 'd2' })];
    h.rows['novaryqItemLink.findMany'] = [{ menuItemId: 'd2' }];
    const body = await (await ask()).json();
    expect(body.novaryq).toEqual({ allowPriceOverride: true });
    expect(body.dishes.map((d: any) => d.locked)).toEqual([false, true]);
  });

  it('answers with an empty menu when there is no branch', async () => {
    h.rows['branch.findMany'] = [];
    expect(await (await ask()).json()).toEqual({ branches: [], branchId: null, categories: [], dishes: [], novaryq: null });
  });
});
