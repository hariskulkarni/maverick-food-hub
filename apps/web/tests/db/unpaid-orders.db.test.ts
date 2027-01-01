/** Orders whose online payment never arrived stay out of money, counts and bills. Real paid, cash, wallet and cancelled orders stay in. */
import { beforeAll, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({ user: { id: '', role: 'SUPER_ADMIN' }, restaurant: { id: '', name: 'T' } }));
vi.mock('@/server/auth', () => ({ auth: async () => ({ user: h.user }) }));
vi.mock('@/server/api-auth', async (real) => ({ ...(await real<object>()), requireRestaurantAdminApi: async () => ({ user: h.user }) }));
vi.mock('@/server/tenancy', async (real) => ({ ...(await real<object>()), requireRestaurant: async () => h.restaurant, requireTenantAdmin: async () => h.restaurant, requireSuperAdmin: async () => h.user }));

import { istHour } from '@/lib/ist';
import { getDispatchInsights } from '@/server/dispatch/insights';
import { invoicePdf } from '@/server/exports';
import { peakHours } from '@/server/platform-analytics';
import { buildSettlementReport } from '@/server/settlement';
import { GET as campaignReport } from '@/app/api/admin/coupon-campaigns/[id]/reports/route';
import { GET as campaignTotals } from '@/app/api/admin/coupon-campaigns/[id]/route';
import { GET as campaignList } from '@/app/api/admin/coupon-campaigns/route';
import { GET as customerPage } from '@/app/api/customer/me/[slug]/route';
import { GET as gmvByDay } from '@/app/api/platform/reports/gmv-by-day/route';
import { GET as paymentSplit } from '@/app/api/platform/reports/payment-mode-split/route';
import { GET as restaurantSales } from '@/app/api/platform/reports/restaurant-sales/route';
import { GET as restaurantDrawer } from '@/app/api/platform/restaurants/[id]/route';
import CampaignsPage from '@/app/admin/coupon-campaigns/page';
import BranchesPage from '@/app/admin/branches/page';
import OrdersPage from '@/app/(customer)/orders/page';
import UsersPage from '@/app/platform/users/page';
import { makeAccount, prisma, uid, type Account } from './fixtures';

const AT = new Date('2033-05-05T10:00:00Z');
const FROM = new Date('2033-05-05T00:00:00Z');
const TO = new Date('2033-05-05T18:00:00Z');
const range = '?from=2033-05-05T00:00:00Z&to=2033-05-05T18:00:00Z';
const ctx = (p: object) => ({ params: Promise.resolve(p) }) as never;

let n = 0;
async function order(acc: Account, status: string, method: string, paid: string | null, total: number, placedAt = AT) {
  return prisma.order.create({
    data: {
      code: `UP-${n++}-${uid()}`, branchId: acc.branch.id, customerId: acc.customer.id, status: status as never, paymentMethod: method as never,
      subtotal: total, total, placedAt, deliveredAt: status === 'DELIVERED' ? placedAt : null, items: { create: [{ name: 'Tikka', unitPrice: total, quantity: 1 }] },
      payments: paid ? { create: [{ method: method as never, status: paid as never, amount: total, providerName: 'razorpay', credentialOwnerId: 'platform' }] } : undefined,
    },
  });
}

let acc: Account;
const o: Record<string, Awaited<ReturnType<typeof order>>> = {};
beforeAll(async () => {
  acc = await makeAccount();
  await prisma.restaurant.update({ where: { id: acc.restaurant.id }, data: { status: 'ACTIVE' } });
  h.restaurant.id = acc.restaurant.id;
  o.online = await order(acc, 'DELIVERED', 'RAZORPAY', 'CAPTURED', 100);
  o.cash = await order(acc, 'DELIVERED', 'COD', null, 200);
  o.wallet = await order(acc, 'RECEIVED', 'WALLET', null, 50);
  o.paidCancelled = await order(acc, 'CANCELLED_BY_RESTAURANT', 'RAZORPAY', 'CAPTURED', 10);
  o.refunded = await order(acc, 'REFUNDED', 'RAZORPAY', 'REFUNDED', 20);
  o.cashCancelled = await order(acc, 'CANCELLED_BY_ADMIN', 'COD', null, 30);
  o.cashFailed = await order(acc, 'DELIVERY_FAILED', 'COD', null, 500);
  h.user.id = acc.customer.id;
});
const addUnpaid = async () => {
  o.waiting = await order(acc, 'PAYMENT_PENDING', 'RAZORPAY', 'PENDING', 800);
  o.failed = await order(acc, 'PAYMENT_FAILED', 'RAZORPAY', 'FAILED', 800);
  o.swept = await order(acc, 'CANCELLED_BY_ADMIN', 'RAZORPAY', 'FAILED', 800);
};

/** Props of the first element in the tree that fits. */
function find(el: any, fits: (props: any) => boolean): any {
  if (Array.isArray(el)) return el.map((e) => find(e, fits)).find(Boolean);
  if (!el?.props) return undefined;
  return fits(el.props) ? el.props : find(el.props.children, fits);
}
const cells = async (res: Response) => (await res.text()).trim().split(/\r?\n/).slice(1).map((l) => l.split(','));

it('settlement statement: the same with and without unpaid orders, and real cancelled orders stay on it', async () => {
  const before = await buildSettlementReport(acc.restaurant.id, FROM, TO);
  await addUnpaid();
  const after = await buildSettlementReport(acc.restaurant.id, FROM, TO);
  expect(after).toEqual(before);
  // o.wallet is still running: neither delivered nor cancelled.
  expect(after.summary).toMatchObject({ deliveredOrders: 2, cancelledOrders: 4 });
  expect(after.lines.map((l) => l.code).sort()).toEqual([o.online, o.cash, o.paidCancelled, o.refunded, o.cashCancelled, o.cashFailed].map((x) => x!.code).sort());
  expect(after.summary.netPayout).not.toBe(0);
});

it('bill: none for an order that was never paid, also after it was closed; every other order keeps its bill', async () => {
  for (const k of ['waiting', 'failed', 'swept']) expect(await invoicePdf(o[k]!.id), k).toBeNull();
  for (const k of ['online', 'cash', 'wallet', 'paidCancelled', 'refunded', 'cashCancelled']) expect((await invoicePdf(o[k]!.id))?.subarray(0, 4).toString(), k).toBe('%PDF');
});

it('platform sales reports count sales as the dashboard does', async () => {
  h.user.role = 'SUPER_ADMIN';
  const req = () => new NextRequest(`http://x/r${range}`);
  expect((await cells(await gmvByDay(req())))[0]!.slice(1, 3)).toEqual(['3', '350.00']);
  expect((await cells(await paymentSplit(req()))).map((r) => r.join()).sort()).toEqual(['COD,1,200.00', 'RAZORPAY,1,100.00', 'WALLET,1,50.00']);
  expect((await cells(await restaurantSales(req()))).find((r) => r[0] === acc.restaurant.id)!.slice(2, 4)).toEqual(['3', '350.00']);
});

it('dispatch insights leave out only orders without the money', async () => {
  const r = await getDispatchInsights({ from: '2033-05-05', to: '2033-05-05', restaurantId: acc.restaurant.id }, { slaMin: 45, includeZones: false });
  expect(r.summary).toMatchObject({ orders: 7, delivered: 2 });
});

it('order counts on customer, branch, restaurant and user pages', async () => {
  expect((await (await customerPage(new Request('http://x'), ctx({ slug: acc.restaurant.slug }))).json()).ordersFromHereCount).toBe(3);
  expect((await (await restaurantDrawer(new NextRequest('http://x'), ctx({ id: acc.restaurant.id }))).json()).restaurant.branches[0]._count.orders).toBe(3);
  expect(find(await BranchesPage(), (p) => p.label === 'Orders').value).toBe('3');
  const users = find(await UsersPage({ searchParams: Promise.resolve({ q: acc.customer.email! }) } as never), (p) => p.initial).initial;
  expect(users[0]._count.orders).toBe(3);
});

it('My orders says how each order was paid', async () => {
  const rows = (await OrdersPage() as any).props.orders;
  const said = (k: string) => rows.find((r: { id: string }) => r.id === o[k]!.id).payment;
  expect(['waiting', 'failed', 'swept', 'online', 'cash', 'wallet', 'paidCancelled', 'refunded'].map(said)).toEqual([
    'Not paid', 'Not paid', 'Not paid', 'Paid online', 'Cash', 'Wallet and rewards', 'Paid online', 'Refunded',
  ]);
});

it('peak hours and coupon campaigns count sales only', async () => {
  const now = new Date();
  const sum = async () => (await peakHours())[istHour(now)]!.count;
  const start = await sum();
  const sale = await order(acc, 'DELIVERED', 'RAZORPAY', 'CAPTURED', 300, now);
  const unpaid = await order(acc, 'PAYMENT_FAILED', 'RAZORPAY', 'FAILED', 800, now);
  const failed = await order(acc, 'DELIVERY_FAILED', 'COD', null, 500, now);
  expect(await sum()).toBe(start + 1);

  const campaign = await prisma.couponCampaign.create({
    data: { restaurantId: acc.restaurant.id, name: 'C', codePrefix: uid(), channel: 'DINE_IN_TO_ONLINE', discountType: 'FIXED', discountValue: 40, distributedCount: 10, validFrom: now } as never,
  });
  const offer = await prisma.offer.create({ data: { restaurantId: acc.restaurant.id, campaignId: campaign.id, name: 'C', type: 'FIXED', flatOff: 40, code: `C${uid()}`, validFrom: now } as never });
  for (const x of [sale, unpaid, failed]) await prisma.offerRedemption.create({ data: { offerId: offer.id, orderId: x.id, userId: acc.customer.id, amountOff: 40 } });

  h.user.role = 'ADMIN';
  const p = ctx({ id: campaign.id });
  expect(await (await campaignReport(new NextRequest('http://x/'), p)).json()).toMatchObject({ redeemed: 1, revenue: 300, totalDiscount: 40, conversionRate: 0.1 });
  expect((await (await campaignTotals(new NextRequest('http://x/'), p)).json()).redemption).toEqual({ redeemed: 1, totalAmountOff: 40 });
  expect((await (await campaignList(new NextRequest('http://x/'))).json()).campaigns[0].offers[0]._count.redemptions).toBe(1);
  expect(find(await CampaignsPage(), (p) => p.kpis).kpis).toMatchObject({ redemptionsThisMonth: 1, revenueThisMonth: 300, avgConversionRate: 0.1 });
});
