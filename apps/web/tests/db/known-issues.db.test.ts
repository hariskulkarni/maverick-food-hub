/** Dish schedules, coupons that apply by themselves, and booking deposits, against real Postgres. */
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@/server/realtime', () => ({ publish: vi.fn() }));
vi.mock('@/server/notifications', () => ({ notify: { sms: vi.fn(async () => undefined) } }));
vi.mock('@/server/push/milestones', () => ({ pushOrderMilestone: vi.fn(async () => undefined) }));
vi.mock('@/server/rider-push', () => ({ notifyRidersOfNewOrder: vi.fn(async () => undefined) }));
vi.mock('@/server/batch-dispatch', () => ({ maybeOfferAsBatch: vi.fn(async () => undefined) }));
vi.mock('@/server/operating-hours', () => ({ isBranchOpenAt: () => ({ isOpen: true, label: 'Open' }), isScheduledTimeInsideOpenWindow: () => true }));

import { quoteCart } from '@/server/checkout-quote';
import { placeOrder } from '@/server/orders';
import { confirmReservation, markDepositReceived } from '@/server/reservations';
import { makeAccount, mappedAddress, prisma, uid, type Account } from './fixtures';

const DAY_MIN = 24 * 60;
const week = (startMin: number, endMin: number) => [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, startMin, endMin }));

let acc: Account;
let addressId: string;
const dish = async (rows: ReturnType<typeof week> = []) => {
  const id = uid();
  const category = await prisma.category.create({ data: { branchId: acc.branch.id, name: id, slug: id } });
  return prisma.menuItem.create({
    data: { branchId: acc.branch.id, categoryId: category.id, name: `Dish ${id}`, slug: id, price: 333.33, availabilities: { create: rows } },
  });
};
const cart = (menuItemId: string) => ({ branchId: acc.branch.id, customerId: acc.customer.id, items: [{ menuItemId, quantity: 1 }], fulfillmentType: 'DELIVERY' as const });
const quote = async (menuItemId: string, extra: object = {}) => {
  const address = await prisma.address.findUniqueOrThrow({ where: { id: addressId } });
  return quoteCart({ ...cart(menuItemId), address, ...extra });
};
const place = (menuItemId: string, couponCode?: string) =>
  placeOrder({ ...cart(menuItemId), addressId, paymentMethod: 'COD', couponCode, offerCode: couponCode } as never);

beforeAll(async () => {
  acc = await makeAccount();
  addressId = await mappedAddress(acc.customer.id);
});

describe('dish schedule', () => {
  it('refuses a dish outside its hours in the quote and in the order', async () => {
    // Open for one minute, 12 hours away from now in India: closed whenever this test runs.
    const ist = Math.floor((Date.now() / 60_000 + 330) % DAY_MIN);
    const start = (ist + DAY_MIN / 2) % (DAY_MIN - 1);
    const m = await dish(week(start, start + 1));
    expect(await quote(m.id)).toMatchObject({ error: `${m.name} is not served right now. Choose a time when it is served at checkout.` });
    await expect(place(m.id)).rejects.toThrow('is not served right now');
  });
  it('accepts it inside its hours, and when every day is off', async () => {
    for (const rows of [week(0, DAY_MIN), week(0, 0)]) expect(await quote((await dish(rows)).id)).not.toHaveProperty('error');
  });
});

describe('coupons that apply by themselves', () => {
  it('adds the best one, the order charges the same, and it is not offered again', async () => {
    const m = await dish();
    const coupon = (code: string, data: object) =>
      prisma.coupon.create({ data: { branchId: acc.branch.id, code: `${code}${uid()}`.toUpperCase(), ...data } });
    await coupon('SMALL', { description: '[FIRST_ORDER] a', flatOff: 10 });
    const best = await coupon('BEST', { description: '[FIRST_ORDER] b', percentOff: 12.5 });
    await coupon('LATER', { description: '[AFTER:1] c', flatOff: 20 });
    await coupon('PLAIN', { description: 'typed only', flatOff: 300 });
    await coupon('BDAY', { description: '[BIRTHDAY] d', flatOff: 300 });

    const plain = await quote(m.id);
    expect(plain).toMatchObject({ autoCoupon: null, discountAmount: 0 });
    const q = await quote(m.id, { autoCoupon: true });
    if ('error' in q) throw new Error(q.error);
    expect(q).toMatchObject({ autoCoupon: best.code, couponApplied: true });
    // A code the customer types wins, even when it is worth nothing.
    expect(await quote(m.id, { autoCoupon: true, couponCode: 'NOSUCHCODE' })).toMatchObject({ autoCoupon: null, discountAmount: 0 });

    const { order } = await place(m.id, q.autoCoupon!);
    expect(Number(order.total)).toBe(q.total);
    expect(Number(order.discountAmount)).toBe(q.discountAmount);
    expect(await prisma.couponRedemption.count({ where: { couponId: best.id } })).toBe(1);

    // The second order: the first-order coupons are over, "after 1 order" begins.
    expect((await quote(m.id, { autoCoupon: true }) as { autoCoupon: string }).autoCoupon).toMatch(/^LATER/);
  });
});

describe('booking deposit', () => {
  it('confirming leaves the deposit alone; staff record it on its own, once', async () => {
    const table = await prisma.restaurantTable.create({ data: { branchId: acc.branch.id, name: uid(), capacity: 4 } as never });
    const r = await prisma.reservation.create({
      data: {
        code: uid(), branchId: acc.branch.id, tableId: table.id, customerId: acc.customer.id, partySize: 2,
        reservedAt: new Date(Date.now() + 864e5), depositAmount: 200, depositPaymentRef: 'gw-1',
      },
    });
    expect(await confirmReservation(r.id)).toMatchObject({ status: 'CONFIRMED', depositPaid: false, depositPaymentRef: 'gw-1' });
    expect(await markDepositReceived(r.id)).toMatchObject({ status: 'CONFIRMED', depositPaid: true });
    await expect(markDepositReceived(r.id)).rejects.toThrow('no deposit left');
  });
});
