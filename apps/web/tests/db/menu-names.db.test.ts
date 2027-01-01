/** Real-PostgreSQL proof of Telugu-only names, and of a combo that loses a dish. Only the sign-in is stubbed. */
import { expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ session: null as any, active: '' }));
vi.mock('@/server/auth', () => ({ auth: async () => h.session }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: h.active }) }), headers: async () => new Headers() }));
vi.mock('@/server/alerts', () => ({ sendMenuToggleAlert: async () => {} }));

import { NextRequest } from 'next/server';
import { PATCH as patchCombo } from '@/app/api/admin/combos/[id]/route';
import { POST as newCombo } from '@/app/api/admin/combos/route';
import { POST as newCategory } from '@/app/api/admin/menu/categories/route';
import { POST as newGroup } from '@/app/api/admin/menu/items/[id]/modifier-groups/route';
import { DELETE as deleteItem } from '@/app/api/admin/menu/items/[id]/route';
import { POST as newItem } from '@/app/api/admin/menu/items/route';
import { makeAccount, prisma } from './fixtures';

const req = (body?: unknown) => new NextRequest('http://localhost:3000/api/x', { method: 'POST', body: JSON.stringify(body ?? {}), headers: { 'content-type': 'application/json' } });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const ok = async (r: Response) => { const b = await r.json(); expect(r.status, JSON.stringify(b)).toBeLessThan(300); return b; };

it('takes Telugu names for categories, dishes and combos, and switches a combo off when a dish of it goes', async () => {
  const acc = await makeAccount();
  await prisma.restaurant.update({ where: { id: acc.restaurant.id }, data: { status: 'ACTIVE' } });
  h.session = { user: { id: acc.restaurant.ownerUserId, role: 'ADMIN', name: 'Owner' } };
  h.active = acc.restaurant.id;
  const branchId = acc.branch.id;

  const cat = await ok(await newCategory(req({ branchId, name: 'బిర్యానీ' })));
  await ok(await newCategory(req({ branchId, name: 'టిఫిన్లు' })));
  expect((await newCategory(req({ branchId, name: ' బిర్యానీ ' }))).status).toBe(409);

  const dish = async (name: string) => ok(await newItem(req({ branchId, categoryId: cat.id, name, price: 100, isVeg: true })));
  const a = await dish('దోస');
  const b = await dish('ఇడ్లీ');
  expect(a.slug).not.toBe(b.slug);

  const combo = async (name: string) => ok(await newCombo(req({ branchId, name, price: 150, items: [{ menuItemId: a.id, quantity: 1 }, { menuItemId: b.id, quantity: 1 }] })));
  await combo('టిఫిన్ కాంబో');
  await combo('ఉదయం కాంబో');

  expect((await newGroup(req({ name: 'Extras', minSelect: 3, maxSelect: 1 }), ctx(a.id))).status).toBe(400);

  await ok(await deleteItem(req(), ctx(a.id)));
  const combos = await prisma.combo.findMany({ where: { branchId } });
  expect(combos.map((c) => c.isAvailable)).toEqual([false, false]);
  expect((await patchCombo(req({ isAvailable: true }), ctx(combos[0].id))).status).toBe(400);
});
