/**
 * Real Postgres: every report download holds exactly the restaurants the Reports page shows, and never one the
 * caller is not an admin of. Only the session and the restaurant-switcher cookie are stubbed.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ user: null as null | { id: string; role: string }, active: undefined as string | undefined }));
vi.mock('@/server/auth', () => ({ auth: vi.fn(async () => (h.user ? { user: h.user } : null)) }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => (h.active ? { value: h.active } : undefined) }), headers: async () => new Headers() }));

import ExcelJS from 'exceljs';
import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { ReportsWorkspace } from '@/app/admin/reports/reports-workspace';
import { uid } from './fixtures';

const load = {
  'daily-sales': () => import('@/app/api/admin/reports/daily-sales/route'),
  'item-sales': () => import('@/app/api/admin/reports/item-sales/route'),
  'cancelled-orders': () => import('@/app/api/admin/reports/cancelled-orders/route'),
  'payment-mode': () => import('@/app/api/admin/reports/payment-mode/route'),
  taxes: () => import('@/app/api/admin/reports/taxes/route'),
  'delivery-fees': () => import('@/app/api/admin/reports/delivery-fees/route'),
  'orders.csv': () => import('@/app/api/admin/reports/orders.csv/route'),
  'orders.xlsx': () => import('@/app/api/admin/reports/orders.xlsx/route'),
};
const slugs = Object.keys(load) as (keyof typeof load)[];
const get = async (slug: keyof typeof load, qs = 'from=2031-03-01&to=2031-03-05'): Promise<Response> =>
  (await load[slug]()).GET(new NextRequest(`http://localhost/api/admin/reports/${slug}?${qs}`));

/** One digit per restaurant (parent 1 and 2 for its two outlets, child 4, stranger 8), so any total says who is in it. */
const amounts = { p1: 1, p2: 2, child: 4, stranger: 8 };
type Who = keyof typeof amounts;
const id = uid();
const ids = {} as Record<'parent' | 'child' | 'stranger', string>;
const owner = {} as Record<'parent' | 'child' | 'stranger', string>;

async function restaurant(who: keyof typeof ids, parentId?: string) {
  owner[who] = (await prisma.user.create({ data: { email: `${who}-${id}@example.test`, role: 'ADMIN' } })).id;
  ids[who] = (await prisma.restaurant.create({ data: { slug: `${who}-${id}`, name: `${who} kitchen`, ownerUserId: owner[who], status: 'ACTIVE', parentId } })).id;
}
async function sales(who: Who, restaurantId: string, customerId: string) {
  const n = amounts[who];
  const b = await prisma.branch.create({ data: { restaurantId, name: who, slug: `${who}-b-${id}`, line1: 'x', city: 'Pune', postalCode: '411001' } });
  const base = { branchId: b.id, customerId, paymentMethod: 'COD' as const, subtotal: n, total: n, taxAmount: n, deliveryFee: n, placedAt: new Date('2031-03-03T10:00:00Z') };
  await prisma.order.create({ data: { ...base, code: `S-${who}-${id}`, status: 'DELIVERED', items: { create: { name: `dish-${who}`, quantity: 1, unitPrice: n } } } });
  await prisma.order.create({ data: { ...base, code: `C-${who}-${id}`, status: 'CANCELLED', cancelledAt: base.placedAt } });
  // Outside the chosen dates: never in the file.
  await prisma.order.create({ data: { ...base, code: `OLD-${who}-${id}`, status: 'DELIVERED', total: 1000, placedAt: new Date('2031-02-01T10:00:00Z') } });
}

/** Which restaurants a download holds, read from its codes, dish names or total. */
async function holds(slug: keyof typeof load): Promise<Who[]> {
  const res = await get(slug);
  expect(res.status, slug).toBe(200);
  const all = Object.keys(amounts) as Who[];
  let text: string;
  if (slug === 'orders.xlsx') {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await res.arrayBuffer());
    text = JSON.stringify(wb.worksheets[0]!.getSheetValues());
  } else text = await res.text();
  expect(text).not.toContain('OLD-');
  if (slug === 'item-sales') return all.filter((w) => text.includes(`dish-${w}`));
  if (slug === 'cancelled-orders' || slug.startsWith('orders.')) return all.filter((w) => text.includes(`C-${w}-`));
  const total = Number(text.trim().split('\n')[1]!.split(',')[slug === 'daily-sales' ? 2 : slug === 'payment-mode' ? 2 : 1]);
  return all.filter((w) => total & amounts[w]);
}
const as = (who: keyof typeof ids, active: keyof typeof ids = who) => { h.user = { id: owner[who], role: 'ADMIN' }; h.active = ids[active]; };
const sharing = (on: boolean) => prisma.restaurant.update({ where: { id: ids.parent }, data: { groupShareReports: on } });

/** The words of the page itself (child components are not run). */
const words = (n: any): string => (Array.isArray(n) ? n.map(words).join('') : n?.props ? words(n.props.children) : typeof n === 'string' || typeof n === 'number' ? String(n) : '');

beforeAll(async () => {
  const customer = await prisma.user.create({ data: { email: `c-${id}@example.test`, role: 'CUSTOMER' } });
  await restaurant('parent');
  await restaurant('child', ids.parent);
  await restaurant('stranger');
  await sales('p1', ids.parent, customer.id);
  await sales('p2', ids.parent, customer.id);
  await sales('child', ids.child, customer.id);
  await sales('stranger', ids.stranger, customer.id);
});
beforeEach(() => sharing(false));
afterAll(() => prisma.$disconnect());

describe('report downloads', () => {
  it.each(slugs)('%s: only the restaurant on screen, unless the page rolls up the group', async (slug) => {
    as('parent');
    expect(await holds(slug)).toEqual(['p1', 'p2']);
    await sharing(true);
    expect(await holds(slug)).toEqual(['p1', 'p2', 'child']);
    as('parent', 'child'); // switched to the child
    expect(await holds(slug)).toEqual(['child']);
  });

  it.each(slugs)("%s: another restaurant's data is out of reach", async (slug) => {
    await sharing(true);
    as('child', 'parent'); // a switcher cookie for a restaurant they do not run
    expect(await holds(slug)).toEqual(['child']);
    as('stranger', 'parent');
    expect(await holds(slug)).toEqual(['stranger']);
    h.user = null;
    expect((await get(slug)).status).toBe(401);
  });

  it('a group file leaves out a child where the parent admin is only kitchen staff', async () => {
    await sharing(true);
    const grant = await prisma.restaurantUser.create({ data: { userId: owner.parent, restaurantId: ids.child, role: 'KITCHEN' } });
    try {
      as('parent');
      for (const slug of slugs) expect(await holds(slug), slug).toEqual(['p1', 'p2']);
      expect(words(await ReportsWorkspace({}))).not.toContain('child kitchen');
      as('parent', 'child');
      for (const slug of slugs) expect((await get(slug)).status, slug).toBe(403);
    } finally {
      await prisma.restaurantUser.delete({ where: { id: grant.id } });
    }
  });

  it('the page says what the files cover', async () => {
    as('parent');
    expect(words(await ReportsWorkspace({}))).toContain('Downloads cover parent kitchen only, all 2 outlets together.');
    await sharing(true);
    expect(words(await ReportsWorkspace({}))).toContain('Downloads cover your whole group: parent kitchen, child kitchen.');
  });
});
