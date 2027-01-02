/** Real Postgres: the staff app shows a restaurant only its own riders, and nobody's place once they are off duty. */
import { afterAll, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ session: null as null | { user: { id: string; role: string } } }));
vi.mock('@/server/auth', () => ({ auth: vi.fn(async () => h.session) }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));

import { NextRequest } from 'next/server';
import { GET as poll } from '@/app/api/admin/live/riders/route';
import { GET as live } from '@/app/api/app/admin/riders/live/route';
import { GET as roster } from '@/app/api/app/admin/riders/roster/route';
import { GET as one } from '@/app/api/app/admin/riders/platform/[id]/route';
import { GET as directory } from '@/app/api/app/admin/riders/platform/route';
import { prisma } from '@/server/db';
import { makeAssignment, makeOrder, makeRestaurant, makeRider } from './rider-fixtures';

const as = (id: string, role = 'ADMIN') => void (h.session = { user: { id, role } });
afterAll(() => prisma.$disconnect());

async function shop() {
  const s = await makeRestaurant();
  await prisma.restaurant.update({ where: { id: s.restaurant.id }, data: { status: 'ACTIVE' } });
  const { user, profile } = await makeRider();
  await prisma.riderProfile.update({ where: { id: profile.id }, data: { riderType: 'DEDICATED', dedicatedRestaurantId: s.restaurant.id, currentLat: 18.521234, currentLng: 73.851234 } });
  return { ...s, rider: { user, profile } };
}

it('a restaurant gets its own riders, waiting orders and positions, and none of another restaurant', async () => {
  const [mine, other] = [await shop(), await shop()];
  const waiting = [(await makeOrder(mine.branch.id)).order, (await makeOrder(other.branch.id)).order];
  for (const s of [mine, other]) {
    const { order } = await makeOrder(s.branch.id, { status: 'RIDER_ASSIGNED' });
    await makeAssignment({ orderId: order.id, riderId: s.rider.profile.id, status: 'ACCEPTED' });
  }
  as(mine.owner.id);
  expect((await (await roster()).json()).riders.map((r: { id: string }) => r.id)).toEqual([mine.rider.profile.id]);
  const body = await (await live()).json();
  expect(body.branches.map((b: { id: string }) => b.id)).toEqual([mine.branch.id]);
  expect(body.waitingOrders.map((o: { id: string }) => o.id)).toEqual([waiting[0]!.id]);
  expect((await (await poll()).json()).riders.map((r: { riderId: string }) => r.riderId)).toEqual([mine.rider.profile.id]);
});

it('an off-duty rider is in the lists without a place, and not in the live positions', async () => {
  const s = await shop();
  await prisma.riderProfile.update({ where: { id: s.rider.profile.id }, data: { isOnline: false } });
  as(s.owner.id);
  expect((await (await poll()).json()).riders).toEqual([]);
  const own = await (await roster()).text();
  const su = await prisma.user.create({ data: { role: 'SUPER_ADMIN', name: 'Super' } });
  as(su.id, 'SUPER_ADMIN');
  const all = await (await directory()).text();
  const detail = await (await one(new NextRequest('http://x'), { params: Promise.resolve({ id: s.rider.profile.id }) })).text();
  for (const text of [own, all, detail]) {
    expect(text).toContain(s.rider.profile.id);
    expect(text).not.toContain('18.521234');
  }
});
