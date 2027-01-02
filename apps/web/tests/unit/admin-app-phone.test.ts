/** Phone orders in the staff app: its own copy of the website's rules gives the same answers, and its one route of its own is gated. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ gate: null as unknown, detail: vi.fn() }));
vi.mock('@/server/tenancy', () => ({ phoneOrderStaff: vi.fn(async () => m.gate) }));
vi.mock('@/server/http/rate-limit', () => ({ rateLimit: async () => ({ ok: true }) }));
vi.mock('@/server/phone-orders', () => ({ PhoneOrderError: class extends Error { status = 404; reason = 'x'; }, phoneOrderDetail: m.detail }));

import { NextRequest } from 'next/server';
import * as app from '../../../admin-native/lib/phone-order';
import * as web from '@/components/phone-orders/draft';
import * as rules from '@/lib/phone-order';
import { areaNote } from '@/lib/geo/pin';
import { GET as qr } from '@/app/api/app/admin/phone/[id]/qr/route';
import { PhoneOrderError } from '@/server/phone-orders';
import { phoneOrderStaff } from '@/server/tenancy';

const menu = {
  branch: { id: 'b1', name: 'Main', open: true, pickup: true, delivery: true },
  categories: [{ id: 'c1', name: 'Mains', items: [
    { id: 'm1', name: 'Chicken Biryani', price: 200, isVeg: false, isAvailable: true,
      variants: [{ id: 'v1', name: 'Half', price: 150, isDefault: false, isAvailable: true }, { id: 'v2', name: 'Full', price: 260, isDefault: true, isAvailable: true }],
      modifierGroups: [{ id: 'g1', name: 'Extras', minSelect: 0, maxSelect: 2, required: true, options: [
        { id: 'o1', name: 'Raita', priceDelta: 20, isDefault: false, isAvailable: true }, { id: 'o2', name: 'Egg', priceDelta: 15, isDefault: false, isAvailable: true }, { id: 'o3', name: 'Salad', priceDelta: 0, isDefault: false, isAvailable: true }] }] },
    { id: 'm2', name: 'Veg Biryani', price: 180, isVeg: true, isAvailable: true }] }],
  combos: [{ id: 'k1', name: 'Family Combo', price: 500 }],
};
const biryani = menu.categories[0]!.items[0]! as app.MenuItem;

/** The same order, typed in on the phone and on the website. */
function draft(over: Partial<app.Draft> = {}): app.Draft {
  const lines = app.addLine([], app.itemLine(biryani, { sizeId: 'v2', optionIds: ['o1'], quantity: 2 }));
  return { ...app.emptyDraft('b1'), phone: '+91 98765 43210', callerName: ' Ravi ', fulfillmentType: 'PICKUP', lines: [{ ...lines[0]!, notes: ' less spicy ' }, ...app.addLine([], app.comboLine(menu.combos[0]!))], notes: 'call first', ...over };
}
const both = (d: app.Draft) => d as unknown as web.Draft;

describe('the order on the phone', () => {
  it('reads numbers, finds steps and sends the same as the website', () => {
    for (const n of ['98765 43210', '+91-9876543210', '09876543210', '0091 9876543210', '12345', '5876543210', '']) expect(app.mobileDigits(n)).toBe(web.mobileDigits(n));
    const address = { line1: '4 Main Road', city: 'Guntur', lat: 16.3, lng: 80.4 };
    for (const d of [
      draft(), draft({ phone: '12' }), draft({ callerName: ' ' }), draft({ lines: [] }), draft({ fulfillmentType: null }), draft({ fulfillmentType: 'DELIVERY' }),
      draft({ fulfillmentType: 'DELIVERY', addressId: 'a1', addressLine: '4 Main Road' }), draft({ fulfillmentType: 'DELIVERY', address, lines: [] }), draft({ edit: { id: 'p1', code: 'X1' }, couponCode: 'SAVE' }),
    ]) {
      expect(app.furthestStep(d)).toBe(web.furthestStep(both(d)));
      expect(app.quoteInput(d)).toEqual(web.quoteInput(both(d)));
      expect(app.orderInput(d)).toEqual(web.orderInput(both(d)));
    }
  });

  it('has the website’s limits and words, and an id the server takes', () => {
    expect([...app.STEPS]).toEqual([...web.STEPS]);
    expect(app.STEP_LABEL).toEqual(web.STEP_LABEL);
    expect([[...app.EXPIRY_CHOICES], app.DEFAULT_EXPIRY_MIN, app.MAX_SENDS, app.SEND_GAP_MS]).toEqual([[...rules.EXPIRY_CHOICES], rules.DEFAULT_EXPIRY_MIN, rules.MAX_SENDS, rules.SEND_GAP_MS]);
    for (let i = 0; i < 20; i++) expect(app.newId()).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(new Set(Array.from({ length: 50 }, app.newId)).size).toBe(50);
    const quote = { subtotal: 540, discount: 0, delivery: 30, packing: 0, tax: 27, total: 597, minOrderShort: 0, gift: 'Lassi', serviceable: true, distanceKm: 2, etaMin: 35, problems: [] };
    for (const d of [draft(), draft({ fulfillmentType: 'DELIVERY', addressId: 'a1', addressLine: '4 Main Road' })]) {
      const mine = app.readBack(d, quote, 'Main'), theirs = web.readBack(both(d), quote as never, 'Main');
      expect([mine.before, mine.dishes]).toEqual([theirs.before, theirs.dishes]);
      expect(mine.after.length).toBe(theirs.after.length);
    }
  });

  it('chooses sizes and add-ons within the rules of the menu', () => {
    const g = biryani.modifierGroups![0]!;
    const start = app.startChoices(biryani);
    expect(start).toEqual({ sizeId: 'v2', optionIds: [], quantity: 1 });
    // "Required" without a number still means one.
    expect(app.choicesDone(biryani, start)).toBe(false);
    const two = app.toggleOption(g, 'o2', app.toggleOption(g, 'o1', []));
    expect(app.toggleOption(g, 'o3', two)).toEqual(['o1', 'o2']);
    expect(app.toggleOption({ ...g, maxSelect: 1 }, 'o3', ['o1'])).toEqual(['o3']);
    const line = app.itemLine(biryani, { sizeId: 'v2', optionIds: two, quantity: 3 });
    expect(line).toMatchObject({ unitPrice: 295, options: 'Full, Raita, Egg', variantId: 'v2', quantity: 3 });
    expect(app.choicesDone(biryani, { ...start, optionIds: two })).toBe(true);
  });

  it('adds to the same dish, but never to one with a note, and finds dishes as the website does', () => {
    const plain = app.itemLine(menu.categories[0]!.items[1]! as app.MenuItem);
    const one = app.addLine([], plain);
    expect(app.addLine(one, plain)).toMatchObject([{ quantity: 2 }]);
    expect(app.addLine([{ ...one[0]!, notes: 'no onion' }], plain)).toHaveLength(2);
    expect(app.setQuantity(one, one[0]!.key, 0)).toEqual([]);
    for (const q of ['biryani', 'veg', 'bir chick', 'zzz', '']) expect(app.findItems(menu, q, null).map((i) => i.id)).toEqual(web.findItems(menu as never, q, null).map((i) => i.id));
    const past = { menuItemId: 'gone', comboId: null, variantId: null, optionIds: [], options: 'Full', quantity: 1, notes: null, name: 'Old dish', unitPrice: 9, available: true };
    expect(app.fromPastLines([past], menu).missing).toEqual(web.fromPastLines([past], menu as never).missing);
  });

  it('holds the last step back until the price is right and the customer has confirmed', () => {
    const quote = { subtotal: 1, discount: 0, delivery: 0, packing: 0, tax: 0, total: 1, minOrderShort: 0, gift: null, serviceable: false, distanceKm: null, etaMin: null, problems: [] };
    const ok = { quote, updating: false, error: null };
    const last = draft({ step: 'confirm' });
    expect(app.unfinished(last, ok, false)).toMatch(/Customer confirmed/);
    expect(app.unfinished(last, ok, true)).toBeNull();
    expect(app.unfinished(last, { ...ok, updating: true }, true)).toMatch(/One moment/);
    expect(app.unfinished(last, { ...ok, quote: { ...quote, minOrderShort: 50 } }, true)).toMatch(/Fix the points/);
    expect(app.unfinished(draft({ step: 'place', fulfillmentType: 'DELIVERY', addressId: 'a' }), ok, false)).toMatch(/do not deliver/);
  });

  it('keeps Indian time whatever the phone is set to, and warns about a pin in another district', () => {
    const at = app.istInstant(app.istParts('2027-01-01T20:00:00Z').day, 9 * 60 + 15);
    expect(at).toBe('2027-01-02T03:45:00.000Z');
    expect(app.istParts(at).min).toBe(555);
    expect(new Date(app.inAnHour(Date.parse('2027-01-01T10:01:00Z'))).toISOString()).toBe('2027-01-01T11:15:00.000Z');
    expect([app.countdown(65_000), app.countdown(3_720_000)]).toEqual(['1:05', '1:02:00']);
    for (const [a, b] of [[{ postalCode: '522001', city: 'Guntur' }, { postalCode: '500001', city: 'Hyderabad' }], [{ postalCode: '', city: 'Guntur' }, { postalCode: '', city: 'Guntur East' }], [{ postalCode: '522001', city: '' }, { postalCode: '', city: 'Guntur' }]] as const) expect(app.areaNote(a, b)).toBe(areaNote(a, b));
    expect(app.toAddress({ ...app.EMPTY_ENTRY, line1: '4 Main Road' })).toBeNull();
    expect(app.toAddress({ ...app.EMPTY_ENTRY, line1: ' 4 Main Road ', pin: { lat: 1, lng: 2 } })).toEqual({ line1: '4 Main Road', label: 'Home', lat: 1, lng: 2 });
  });

  it('follows the payment as the website does', () => {
    const row = (stage: string, min = 3) => ({ id: 'p1', stage, expiresAt: new Date(min * 60_000).toISOString() }) as never;
    for (const s of Object.keys(app.STAGE)) {
      expect(app.isWaiting(row(s))).toBe(web.isWaiting(row(s)));
      for (const min of [-1, 3, 9]) expect(app.shouldCall(row(s, min), 0)).toBe(web.shouldCall(row(s, min), 0));
      expect(app.newlyPaid(new Map([['p1', 'SENT']]), [row(s)])).toEqual(web.newlyPaid(new Map([['p1', 'SENT']]), [row(s)]));
    }
    expect(app.newlyPaid(null, [row('PAID')])).toEqual([]);
  });
});

describe('the QR code of a payment link', () => {
  const get = () => qr(new NextRequest('http://localhost/api/app/admin/phone/p1/qr?restaurantId=r1'), { params: Promise.resolve({ id: 'p1' }) });
  const link = 'https://example.test/pay/abc#secret';
  beforeEach(() => { vi.clearAllMocks(); m.gate = { userId: 'u1', restaurantId: 'r1', role: 'ADMIN' }; m.detail.mockResolvedValue({ phoneOrder: { link } }); });

  it('is refused by the gate of phone orders, for the named restaurant', async () => {
    for (const status of [401, 403, 404]) {
      m.gate = Response.json({ error: 'no' }, { status });
      expect((await get()).status).toBe(status);
    }
    expect(phoneOrderStaff).toHaveBeenLastCalledWith('r1');
    expect(m.detail).not.toHaveBeenCalled();
  });
  it('answers with squares only, and not for a paid order or one of somebody else', async () => {
    const r = await get();
    expect(r.headers.get('cache-control')).toBe('no-store');
    const { rows } = await r.json() as { rows: string[] };
    expect(rows.every((x) => x.length === rows.length && /^[01]+$/.test(x))).toBe(true);
    // The corner every code starts with.
    expect(rows[0]!.startsWith('11111110')).toBe(true);
    m.detail.mockResolvedValue({ phoneOrder: { link: '' } });
    expect((await get()).status).toBe(409);
    m.detail.mockRejectedValue(new (PhoneOrderError as unknown as new (s: string) => Error)('Not found'));
    expect((await get()).status).toBe(404);
  });
});
