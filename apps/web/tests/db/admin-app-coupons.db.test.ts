/** Real Postgres: a restaurant gets the campaigns, report and poster of its own only, with phone numbers masked. */
import { afterAll, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ session: null as null | { user: { id: string; role: string } } }));
vi.mock('@/server/auth', () => ({ auth: vi.fn(async () => h.session) }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));

import { NextRequest } from 'next/server';
import { GET as list } from '@/app/api/app/admin/coupons/campaigns/route';
import { GET as report } from '@/app/api/app/admin/coupons/campaigns/[id]/report/route';
import { GET as poster } from '@/app/api/app/admin/coupons/campaigns/[id]/poster/route';
import { GET as bonus } from '@/app/api/app/admin/rewards/signup-bonus/route';
import { prisma, uid } from './fixtures';
import { makeOrder, makeRestaurant } from './rider-fixtures';

afterAll(() => prisma.$disconnect());

async function shop() {
  const s = await makeRestaurant();
  await prisma.restaurant.update({ where: { id: s.restaurant.id }, data: { status: 'ACTIVE' } });
  const code = `T${uid()}`.toUpperCase().slice(0, 16);
  const campaign = await prisma.couponCampaign.create({ data: { restaurantId: s.restaurant.id, name: `Own ${code}`, codePrefix: code, channel: 'DINE_IN_TO_ONLINE', discountType: 'PERCENTAGE', discountValue: 20, validFrom: new Date(), distributedCount: 10, status: 'ACTIVE' } });
  const offer = await prisma.offer.create({ data: { name: code, type: 'DINE_IN_TO_ONLINE', code, percentOff: 20, restaurantId: s.restaurant.id, validFrom: new Date(), campaignId: campaign.id } });
  const { order } = await makeOrder(s.branch.id, { status: 'DELIVERED' });
  await prisma.offerRedemption.create({ data: { offerId: offer.id, orderId: order.id, userId: order.customerId, amountOff: 30, channel: 'ONLINE' } });
  return { ...s, campaign, code, order };
}

it('campaigns, report and poster stay inside the restaurant', async () => {
  const [mine, other] = [await shop(), await shop()];
  h.session = { user: { id: mine.owner.id, role: 'ADMIN' } };
  expect((await (await list()).json()).campaigns.map((c: { id: string }) => c.id)).toEqual([mine.campaign.id]);
  const at = (id: string) => ({ params: Promise.resolve({ id }) });
  const req = () => new NextRequest('http://x/?range=7d');
  for (const route of [report, poster]) expect((await route(req(), at(other.campaign.id))).status).toBe(404);
  const phone = `+9190${String(Date.now()).slice(-8)}`;
  await prisma.user.update({ where: { id: mine.order.customerId }, data: { phone } });
  const body = await (await report(req(), at(mine.campaign.id))).json();
  expect(body).toMatchObject({ redeemed: 1, totalDiscount: 30, distributed: 10, code: mine.code });
  expect(body.recent[0].phone).toBe(`91******${phone.slice(-4)}`);
  const paper = await (await poster(req(), at(mine.campaign.id))).json();
  expect(paper.url).toContain(`code=${mine.code}`);
  expect(paper.qr).toMatch(/^data:image\/png;base64,/);
  expect((await bonus()).status).toBe(403);
});
