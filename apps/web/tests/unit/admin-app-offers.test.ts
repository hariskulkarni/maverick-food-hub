/** Promotions in the staff app: who may read them, that only one's own are read, and the rules of the forms. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => {
  const none = () => vi.fn(async (_q?: any): Promise<any> => []);
  const zero = () => vi.fn(async (_q?: any) => 0);
  return {
    branch: { findMany: none(), findFirst: none() }, category: { findMany: none() }, menuItem: { findMany: none() }, offer: { findMany: none() }, offerRedemption: { count: zero() },
    happyHourRule: { findMany: none() }, auditLog: { findMany: none() }, combo: { findMany: none() }, freebieRule: { findMany: none() }, crossSell: { findMany: none() },
    coupon: { count: zero() }, couponCampaign: { count: zero() }, challenge: { count: zero() },
  };
});
const m = vi.hoisted(() => ({ gate: null as unknown }));
vi.mock('@/server/db', () => ({ prisma: db }));
vi.mock('@/server/tenancy', () => ({ tenantAdminOrError: async () => m.gate, requireRestaurant: async () => m.gate }));
vi.mock('@/server/api-auth', () => ({ requireRestaurantAdminApi: async () => null }));

import { GET } from '@/app/api/app/admin/offers/route';
import { offerError } from '@/app/api/admin/offers/_schema';
import { hoursToRows, rowsToHours } from '@/lib/offer-schedule';
import * as O from '../../../admin-native/lib/offers';
import * as W from '../../../admin-native/lib/offers-when';
import te from '../../../admin-native/lib/i18n/te.json';
import mine from '../../../admin-native/lib/i18n/parts/i.json';
import { Translator } from '../../../admin-native/lib/i18n/translate';

const offerRow = {
  id: 'o1', name: 'Ten off', description: null, type: 'PERCENTAGE', code: 'TEN', percentOff: 10, flatOff: null, maxDiscount: '50', minOrderAmount: '200', rewardConfig: null, restaurantId: 'r1', branchId: null,
  issuedChannel: 'ANY', redeemChannel: 'ANY', minCustomerOrders: 0, validFrom: new Date('2026-12-01T00:00:00Z'), validTo: null, usageLimit: null, usedCount: 4, perUserLimit: 1, isActive: true, priority: 0, autoApply: false,
  stackable: false, imageUrl: null, fulfillmentScope: [], schedules: [], appliesToCategories: [{ categoryId: 'c1' }], appliesToItems: [], createdById: 'SECRET', _count: { redemptions: 4 },
};
beforeEach(() => {
  vi.clearAllMocks();
  m.gate = { id: 'r1', allowFreebies: true };
  db.branch.findMany.mockResolvedValue([{ id: 'b1', name: 'Main', isActive: true }]);
  db.branch.findFirst.mockResolvedValue({ id: 'b1' });
  db.offer.findMany.mockResolvedValue([offerRow]);
});

describe('GET /api/app/admin/offers', () => {
  it('passes on the refusal of the gate and reads nothing', async () => {
    for (const status of [401, 403]) {
      m.gate = Response.json({ error: 'no' }, { status });
      expect((await GET()).status).toBe(status);
    }
    for (const model of Object.values(db)) for (const call of Object.values(model)) expect(call).not.toHaveBeenCalled();
  });

  it('reads only the restaurant of the gate', async () => {
    await GET();
    const where = (f: { mock: { calls: any[][] } }) => f.mock.calls.map((c) => c[0]?.where);
    expect(where(db.branch.findMany)).toEqual([{ restaurantId: 'r1' }]);
    expect(where(db.branch.findFirst)).toEqual([{ restaurantId: 'r1' }, { restaurantId: 'r1' }]);
    expect(where(db.offer.findMany)).toEqual([{ OR: [{ restaurantId: 'r1' }, { branchId: { in: ['b1'] } }] }]);
    expect(where(db.happyHourRule.findMany)).toEqual([{ restaurantId: 'r1' }]);
    expect(where(db.auditLog.findMany)[0]).toMatchObject({ restaurantId: 'r1', action: 'happyhour.applied' });
    expect(where(db.combo.findMany)).toEqual(expect.arrayContaining([{ branch: { restaurantId: 'r1' } }, { branchId: 'b1' }]));
    expect(where(db.freebieRule.findMany)).toEqual([{ branchId: 'b1' }]);
    expect(where(db.crossSell.findMany)).toEqual([{ parentItem: { branch: { restaurantId: 'r1' } } }]);
    for (const w of [...where(db.category.findMany), ...where(db.menuItem.findMany)]) expect(w).toEqual({ branchId: { in: ['b1'] } });
    expect(where(db.coupon.count)[0]).toMatchObject({ branchId: { in: ['b1'] } });
    for (const f of [db.couponCampaign.count, db.challenge.count]) expect(where(f)[0]).toMatchObject({ restaurantId: 'r1' });
  });

  it('answers in the shape of the app, without the people behind it, and is never kept', async () => {
    const r = await GET();
    expect(r.headers.get('cache-control')).toBe('no-store');
    const text = await r.text();
    expect(text).not.toContain('SECRET');
    expect(JSON.parse(text)).toMatchObject({
      restaurantId: 'r1', offers: [{ id: 'o1', maxDiscount: 50, minOrderAmount: 200, categoryIds: ['c1'], itemIds: [] }], offerNumbers: { topPerformerName: 'Ten off', topPerformerUsedCount: 4 },
      comboBranchId: 'b1', freebieBranchId: 'b1', allowFreebies: true, others: { coupons: 0, campaigns: 0, challenges: 0 },
    });
  });

  it('works for a restaurant without a branch', async () => {
    db.branch.findMany.mockResolvedValue([]);
    db.branch.findFirst.mockResolvedValue(null);
    expect(await (await GET()).json()).toMatchObject({ comboBranchId: null, combos: [], freebieBranchId: null, freebies: [] });
  });
});

const now = Date.parse('2027-01-01T12:00:00Z'); // Friday, 5:30 PM in India
const text = (min: number | null) => (min === null ? '' : `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`);

describe('days and hours', () => {
  it('make the same rows as the website, and read them back the same', () => {
    for (const days of [[], [5], [0, 6], [1, 2, 3, 4, 5]])
      for (const [start, end] of [[null, null], [1020, 1200], [1320, 120], [600, 1440], [0, 300]] as [number | null, number | null][]) {
        const web = hoursToRows({ days, start: text(start), end: text(end) });
        const rows = W.windowRows({ days, start, end });
        expect(rows).toEqual('rows' in web ? web.rows : web);
        const back = W.rowsWindow(rows);
        const webBack = rowsToHours(rows);
        expect({ days: back.days, start: text(back.start), end: text(back.end) }).toEqual({ days: webBack.days, start: webBack.start, end: webBack.end });
      }
  });
  it('are in India time', () => {
    expect(W.indiaTime('2026-12-31T19:00:00Z')).toEqual({ day: '2027-01-01', dayOfWeek: 5, minute: 30 });
    expect(W.indiaInstant('2027-01-01', 30)).toBe('2026-12-31T19:00:00.000Z');
    expect(W.inHours([{ dayOfWeek: 5, startMin: 1020, endMin: 1200 }], now)).toBe(true);
    expect(W.inHours([{ dayOfWeek: 5, startMin: 1080, endMin: 1200 }], now)).toBe(false);
  });
  it('a month starts on its weekday and has all its days', () => {
    expect(W.monthDays('2027-01').slice(0, 6)).toEqual([null, null, null, null, null, '2027-01-01']);
    expect(W.monthDays('2028-02').at(-1)).toBe('2028-02-29');
    expect(W.addMonths('2027-01', -1)).toBe('2026-12');
  });
});

const dish = (id: string, price: number, categoryId = 'c1', branchId = 'b1'): O.Dish => ({ id, name: id, price, categoryId, branchId, isAvailable: true, thumb: null });
const dishes = [dish('dosa', 100), dish('idli', 60), dish('tea', 20, 'c2'), dish('far', 90, 'c9', 'b2')];
const filled: Record<O.OfferType, Partial<O.OfferDraft>> = {
  PERCENTAGE: { percentOff: '10' }, FIXED: { flatOff: '50' }, BUY_X_GET_Y: {}, COMBO_DISCOUNT: { together: [{ id: 'dosa', qty: 1 }, { id: 'tea', qty: 2 }], togetherPrice: '120' }, FREE_ITEM_ABOVE: { giftId: 'tea', giftFrom: '200' },
  FIRST_ORDER: { flatOff: '50' }, REPEAT_CUSTOMER: { percentOff: '10' }, DINE_IN_TO_ONLINE: { percentOff: '10' }, ONLINE_TO_DINE_IN: { percentOff: '10' },
};
const draft = (type: O.OfferType, more: Partial<O.OfferDraft> = {}): O.OfferDraft => ({ ...O.offerDraft({ type }), name: 'X', autoApply: true, ...filled[type], ...more });
const serverSays = (d: O.OfferDraft) => { const b = O.offerBody(d); return offerError({ ...b, validFrom: new Date(b.validFrom ?? now), validTo: b.validTo ? new Date(b.validTo) : null } as Parameters<typeof offerError>[0]); };

describe('the form of an offer', () => {
  it('agrees with the server about what is complete, for every type', () => {
    for (const { id } of O.OFFER_TYPES) {
      expect(O.offerWrong(draft(id), now), id).toEqual({});
      expect(serverSays(draft(id)), id).toBeNull();
      if (id === 'BUY_X_GET_Y') continue;
      const empty: O.OfferDraft = { ...O.offerDraft({ type: id }), name: 'X', autoApply: true };
      expect(Object.keys(O.offerWrong(empty, now)).length, id).toBeGreaterThan(0);
      expect(serverSays(empty), id).not.toBeNull();
    }
    for (const bad of [{ autoApply: false }, { validFrom: '2027-02-02T00:00:00Z', validTo: '2027-02-01T00:00:00Z' }]) {
      expect(Object.keys(O.offerWrong(draft('FIXED', bad), now))).toHaveLength(1);
      expect(serverSays(draft('FIXED', bad))).not.toBeNull();
      expect(O.offerWrong(draft('FIXED', { ...bad, isActive: false }), now)).toEqual({});
    }
  });

  it('sends only what was changed, and leaves hours it cannot show alone', () => {
    const saved = { ...offerRow, validFrom: '2026-12-01T00:00:00.000Z', maxDiscount: 50, minOrderAmount: 200, thumb: null, categoryIds: ['c1'], itemIds: [], schedules: [{ dayOfWeek: 1, startMin: 600, endMin: 660 }, { dayOfWeek: 2, startMin: 900, endMin: 960 }] } as unknown as O.Offer;
    const start = O.offerDraft(saved);
    expect(O.changes(O.offerBody(start), O.offerBody(start))).toEqual({});
    expect(O.changes(O.offerBody({ ...start, name: 'New' }), O.offerBody(start))).toEqual({ name: 'New' });
  });

  it('reads an old buy and get offer with one dish on each side', () => {
    const d = O.offerDraft({ type: 'BUY_X_GET_Y', rewardConfig: { buyItemId: 'dosa', getItemId: 'tea', buyQty: 2, getDiscountPct: 50 } });
    expect(d).toMatchObject({ buyScope: 'ITEMS', buyItemIds: ['dosa'], getScope: 'ITEMS', getItemIds: ['tea'], getDiscountValue: '50' });
    expect(O.offerReward(O.offerBody(d))).toBe('Buy 2, get 1 at 50% off');
  });

  it('shows an example of real dishes that reaches what the offer asks for', () => {
    const total = (d: O.OfferDraft) => O.exampleCart(d, dishes).reduce((n, l) => n + l.unitPrice * l.quantity, 0);
    expect(total(draft('PERCENTAGE', { minOrderAmount: '500' }))).toBeGreaterThanOrEqual(500);
    expect(total(draft('FREE_ITEM_ABOVE')) - 20).toBeGreaterThanOrEqual(200);
    expect(O.exampleCart(draft('COMBO_DISCOUNT'), dishes).map((l) => [l.name, l.quantity])).toEqual([['dosa', 1], ['tea', 2]]);
    expect(O.exampleCart(draft('PERCENTAGE', { branchId: 'b2' }), dishes).map((l) => l.name)).toEqual(['far']);
    expect(O.exampleCart(draft('PERCENTAGE'), [])).toEqual([]);
    expect(O.previewBody(draft('FIRST_ORDER', { isActive: false }), dishes, 'b1')).toMatchObject({ customerOrderCount: 0, branchId: 'b1', draft: { isActive: true } });
  });

  it('knows what runs now', () => {
    const o = { ...offerRow, validFrom: '2026-12-01T00:00:00Z' } as unknown as O.Offer;
    const state = (x: Partial<O.Offer>) => O.offerState({ ...o, ...x }, now);
    expect(state({})).toBe('running');
    expect(state({ isActive: false })).toBe('off');
    expect(state({ validTo: '2026-12-31T00:00:00Z' })).toBe('ended');
    expect(state({ validFrom: '2027-02-01T00:00:00Z' })).toBe('upcoming');
    expect(state({ schedules: [{ dayOfWeek: 1, startMin: 0, endMin: 1440 }] })).toBe('hours');
    expect(state({ usageLimit: 4 })).toBe('used');
    expect(state({ redeemChannel: 'DINE_IN' })).toBe('unusable');
  });
});

describe('happy hours, combos and suggestions', () => {
  it('sends the discount and the scope as a whole when a part of it changed', () => {
    const start = O.happyDraft({ name: 'Evening', scope: 'CATEGORY', categoryId: 'c1', percentOff: 10, validFrom: '2026-12-01T00:00:00Z' });
    expect(O.happyChanges({ ...start, name: 'Late' }, start)).toEqual({ name: 'Late' });
    expect(O.happyChanges({ ...start, percentOff: '20' }, start)).toEqual({ discountType: 'PERCENTAGE', percentOff: 20, fixedPrice: null, amountOff: null });
    expect(O.happyChanges({ ...start, scope: 'RESTAURANT' }, start)).toEqual({ scope: 'RESTAURANT', categoryId: null, menuItemId: null, comboId: null });
    expect(O.happyWrong(start, now)).toEqual({});
    expect(Object.keys(O.happyWrong({ ...start, name: 'E', categoryId: null, percentOff: '', validTo: '2026-11-01T00:00:00Z' }, now)).sort()).toEqual(['discount', 'name', 'target', 'validTo']);
  });
  it('asks for two dishes and a price', () => {
    expect(Object.keys(O.comboWrong(O.comboDraft()))).toEqual(['name', 'items', 'price']);
  });
  it('groups suggestions by dish and title', () => {
    const pair = (id: string, kind: string, suggestedItemId: string, sortOrder = 0): O.CrossSell => ({ id, parentItemId: 'dosa', suggestedItemId, sortOrder, kind, surface: 'pdp', source: 'manual', isActive: true });
    const pairs = [pair('1', 'add_side', 'idli'), pair('2', 'add_drink', 'tea', 2), pair('3', 'add_drink', 'idli', 1)];
    expect(O.pairGroups(pairs, dishes, 'TEA')[0]?.rows.map((r) => r.id)).toEqual(['3', '2', '1']);
    expect(O.pairGroups(pairs, dishes, 'pizza')).toEqual([]);
  });
});

it('the sentences made of parts are all in Telugu', () => {
  const t = new Translator(te, mine);
  const rewards = [...O.OFFER_TYPES.map(({ id }) => O.offerReward(O.offerBody(draft(id)))), ...(['PERCENT', 'FIXED', 'FIXED_PRICE'] as const).map((getDiscountType) => O.offerReward(O.offerBody(draft('BUY_X_GET_Y', { getDiscountType, getDiscountValue: '30' })))),
    O.offerReward(O.offerBody(draft('PERCENTAGE', { maxDiscount: '1500' }))), O.happyReward({ discountType: 'FIXED_PRICE', percentOff: null, fixedPrice: 99, amountOff: null })];
  for (const text of [...rewards, 'Used 1 time', 'Used 3 times', 'Used 3 of 10 times', '2 categories', 'Orders from ₹1,200', 'From ₹200', '4 now', '12 gifts given so far', 'Saves ₹30'])
    expect(t.text(text), text).not.toMatch(/[A-Za-z]{2}/);
});
