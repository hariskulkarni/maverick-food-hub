/** Money faults found before go-live, one check each. */
import { describe, expect, it, vi } from 'vitest';
vi.mock('@/server/db', () => ({ prisma: {} }));

import { evaluateOffer, pickBestOffers, type OfferContext, type OfferRow } from '@/server/offers';
import { chooseDiscounts } from '@/server/checkout-rules';
import { pricing } from '@/server/pricing';
import { orderValue } from '@/server/reports/revenue';
import { hoursToRows, rowsToHours } from '@/lib/offer-schedule';
import { offerError } from '@/app/api/admin/offers/_schema';
import { codeText, dateText, optionalCode, periodError } from '@/app/api/admin/coupons/_schema';

const offer = (o: Partial<OfferRow>): OfferRow => ({
  id: 'o', name: 'o', type: 'FIXED', code: null, percentOff: null, flatOff: null, maxDiscount: null, minOrderAmount: null, rewardConfig: null,
  restaurantId: null, branchId: null, appliesToCategories: [], appliesToItems: [], issuedChannel: 'ANY', redeemChannel: 'ANY', minCustomerOrders: 0,
  validFrom: new Date(0), validTo: null, usageLimit: null, usedCount: 0, perUserLimit: 1, isActive: true, priority: 0, autoApply: true, stackable: false, ...o,
});
type Line = [id: string, price: number, qty: number, category?: string];
const ctx = (lines: Line[], more: Partial<OfferContext> = {}): OfferContext => ({
  cart: lines.map(([menuItemId, unitPrice, quantity, categoryId]) => ({ menuItemId, unitPrice, quantity, categoryId: categoryId ?? null })),
  subtotal: lines.reduce((s, l) => s + l[1] * l[2], 0),
  channel: 'ONLINE', branchId: 'b', restaurantId: 'r', customerOrderCount: 0, customerRedemptionsForOffer: 0, ...more,
});
const off = (o: Partial<OfferRow>, lines: Line[], more?: Partial<OfferContext>) => {
  const r = evaluateOffer(offer(o), ctx(lines, more));
  return r.eligible ? r.amountOff : 0;
};
const bogo = (cfg: object) => ({ type: 'BUY_X_GET_Y' as const, rewardConfig: { buyQty: 1, getQty: 1, buyScope: 'ALL', getScope: 'ALL', getDiscountType: 'PERCENT', getDiscountValue: 100, getItemSelect: 'LOWER', ...cfg } });

describe('buy X get Y', () => {
  it('a dish that is bought cannot also be the free one', () => {
    const both = bogo({ buyScope: 'ITEMS', buyItemIds: ['a'], getScope: 'ITEMS', getItemIds: ['a', 'b'] });
    expect(off(both, [['a', 200, 1]])).toBe(0);
    expect(off(both, [['a', 200, 2]])).toBe(200);
    expect(off(both, [['a', 200, 1], ['b', 50, 1]])).toBe(50);
  });
  it('"same item" counts each dish on its own', () => {
    const same = bogo({ getItemSelect: 'SAME' });
    expect(off(same, [['a', 200, 1], ['b', 50, 1]])).toBe(0);
    expect(off(same, [['a', 200, 2], ['b', 50, 3]])).toBe(250);
  });
  it('never takes off more than the food costs', () => {
    for (const cfg of [{}, { getDiscountType: 'FIXED', getDiscountValue: 9999 }, { getQty: 5 }]) {
      const lines: Line[] = [['a', 99.99, 3], ['b', 0.01, 4]];
      expect(off(bogo(cfg), lines)).toBeLessThan(ctx(lines).subtotal);
    }
  });
});

describe('other offers', () => {
  it('a combo that lists a dish twice needs two of it', () => {
    const combo = { type: 'COMBO_DISCOUNT' as const, rewardConfig: { items: [{ id: 'a', qty: 1 }, { id: 'a', qty: 1 }], comboPrice: 250 } };
    expect(off(combo, [['a', 200, 1]])).toBe(0);
    expect(off(combo, [['a', 200, 2]])).toBe(150);
  });
  it('the free dish does not help to reach its own threshold', () => {
    const free = { type: 'FREE_ITEM_ABOVE' as const, rewardConfig: { itemId: 'gift', threshold: 500 } };
    expect(off(free, [['a', 450, 1], ['gift', 100, 1]])).toBe(0);
    expect(off(free, [['a', 500, 1], ['gift', 100, 1]])).toBe(100);
  });
  it('stacked offers add up but never exceed the food', () => {
    const stack = ['x', 'y'].map((id) => offer({ id, flatOff: 80, stackable: true }));
    const auto = pickBestOffers(stack, ctx([['a', 100, 1]])).winners;
    const { offers } = chooseDiscounts({ subtotal: 100, auto, typed: null, coupon: null });
    expect(offers.reduce((s, o) => s + o.amountOff, 0)).toBe(100);
  });
  it('a free delivery reward waives the fee and leaves the food price', () => {
    const auto = pickBestOffers([offer({ rewardConfig: { freeDelivery: true } })], ctx([['a', 300, 1]], { deliveryFee: 40, fulfillmentType: 'DELIVERY' })).winners;
    const { offers } = chooseDiscounts({ subtotal: 300, auto, typed: null, coupon: null, deliveryFee: 40 });
    const p = pricing({ lines: [{ unitPrice: 300, quantity: 1 }], taxRatePct: 0, baseDeliveryFee: 40, perKmDeliveryFee: 0, offers });
    expect([p.deliveryFee, p.discountAmount, p.total]).toEqual([0, 0, 300]);
    expect(off({ rewardConfig: { freeDelivery: true } }, [['a', 300, 1]], { deliveryFee: 0, fulfillmentType: 'PICKUP' })).toBe(0);
  });
});

describe('offer hours', () => {
  const save = (days: number[], start: string, end: string) => {
    const r = hoursToRows({ days, start, end });
    if ('error' in r) throw new Error(r.error);
    return r.rows;
  };
  it('overnight hours run into the next morning, and come back the same in the editor', () => {
    const rows = save([5, 6], '22:00', '02:00');
    expect(rows).toEqual([
      { dayOfWeek: 5, startMin: 1320, endMin: 1440 }, { dayOfWeek: 6, startMin: 0, endMin: 120 },
      { dayOfWeek: 6, startMin: 1320, endMin: 1440 }, { dayOfWeek: 0, startMin: 0, endMin: 120 },
    ]);
    expect(rowsToHours(rows)).toEqual({ days: [5, 6], start: '22:00', end: '02:00' });
    const at = (iso: string) => off({ flatOff: 10, schedules: rows }, [['a', 100, 1]], { now: new Date(iso) });
    expect(at('2026-05-15T23:00:00+05:30')).toBe(10); // Friday night
    expect(at('2026-05-17T01:00:00+05:30')).toBe(10); // Saturday night, past midnight
    expect(at('2026-05-15T01:00:00+05:30')).toBe(0);
    expect(at('2026-05-16T12:00:00+05:30')).toBe(0);
  });
  it.each([
    [[1, 2], '', ''], [[1], '12:00', '15:30'], [[3], '18:00', '00:00'], [[0, 1, 2, 3, 4, 5, 6], '22:00', '02:00'], [[], '', ''],
  ])('%j %s-%s survives saving', (days, start, end) => {
    expect(rowsToHours(save(days, start, end))).toEqual({ days, start, end });
  });
  it('times without days mean every day; half a window is refused', () => {
    expect(save([], '12:00', '15:00')).toHaveLength(7);
    for (const [start, end] of [['12:00', ''], ['', '12:00'], ['12:00', '12:00']]) expect(hoursToRows({ days: [1], start: start!, end: end! })).toHaveProperty('error');
  });
});

describe('what may be saved', () => {
  const draft = { type: 'PERCENTAGE', code: 'A10', autoApply: false, isActive: true, percentOff: 10, flatOff: null, rewardConfig: null, validFrom: new Date('2027-01-01'), validTo: null };
  it('an active offer needs a reward, a way to use it and a period', () => {
    expect(offerError(draft)).toBeNull();
    for (const bad of [
      { percentOff: 0 }, { type: 'FIXED' }, { type: 'FIRST_ORDER', percentOff: null }, { code: null }, { validTo: new Date('2026-12-01') },
      bogo({ buyScope: 'ITEMS', buyItemIds: [] }), { type: 'COMBO_DISCOUNT', rewardConfig: { items: [{ id: 'a', qty: 1 }], comboPrice: 9 } },
      { type: 'FREE_ITEM_ABOVE', rewardConfig: { itemId: '', threshold: 9 } },
    ]) {
      expect(offerError({ ...draft, ...bad }), JSON.stringify(bad)).toBeTruthy();
      expect(offerError({ ...draft, ...bad, isActive: false })).toBeNull();
    }
  });
  it('codes, dates and periods', () => {
    for (const bad of ['   ', 'A B', 'A', 'x'.repeat(41)]) expect(codeText.safeParse(bad).success, bad).toBe(false);
    expect(codeText.parse(' save-10 ')).toBe('SAVE-10');
    expect([optionalCode.parse('  '), optionalCode.parse(null), optionalCode.parse('ab')]).toEqual([null, null, 'AB']);
    expect([dateText.safeParse('zzz').success, dateText.safeParse('2027-03-01').success]).toEqual([false, true]);
    expect([periodError(new Date(2), new Date(1)), periodError(new Date(1), null)]).toEqual([expect.any(String), null]);
  });
});

it('wallet money is part of what an order sold for', () => {
  expect(orderValue({ subtotal: '500', discountAmount: '50', taxAmount: '22.5', deliveryFee: '40', packagingFee: '10', total: '22.5' } as never)).toBe(522.5);
});
