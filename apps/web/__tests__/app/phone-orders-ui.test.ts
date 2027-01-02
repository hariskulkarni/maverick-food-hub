/** The phone order screens: what is typed becomes the right request, and the customer sees the right page. */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addLine, draftFromDetail, emptyDraft, findItems, fromPastLines, furthestStep, itemLine, loadDraft, mobileDigits, newlyPaid, orderInput, quoteInput, readBack,
  clearDraft, keptRestaurantId, saveDraft, setQuantity, shouldCall, type Draft, type Menu, type MenuItem,
} from '@/components/phone-orders/draft';
import { pollDelay, screenFor, takeToken } from '@/components/phone-orders/pay-state';
import { clock } from '@/components/phone-orders/countdown';
import { toPhoneAddress } from '@/components/phone-orders/address-entry';
import { LiveList } from '@/components/phone-orders/live-list';
import { SendPanel } from '@/components/phone-orders/send-panel';
import { StaffProvider } from '@/components/phone-orders/staff';
import { callFor } from '@/components/phone-orders/api';
import { findRestaurants } from '@/components/phone-orders/restaurants';
import { MenuPanel } from '@/components/phone-orders/menu-panel';
import AdminPage from '@/app/admin/phone-orders/page';
import PlatformPage from '@/app/platform/phone-orders/page';
import type { PayView, PhoneOrderPastLine, PhoneOrderQuote, PhoneOrderRow } from '@/lib/phone-order';

const h = vi.hoisted(() => ({ role: null as string | null, member: 'ADMIN' }));
vi.mock('@/server/auth', () => ({ auth: async () => (h.role ? { user: { id: 'u1', role: h.role } } : null) }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock('@/server/db', () => ({
  prisma: {
    branchUser: { findMany: async () => [] }, restaurantUser: { findMany: async () => [{ restaurantId: 'r1', role: h.member, restaurant: { id: 'r1', name: 'Test Kitchen', status: 'ACTIVE', parentId: null } }] },
    restaurant: { findMany: async () => [] },
    branch: { findMany: async () => [] },
  },
}));

const dish = (id: string, name: string, o: Partial<MenuItem> = {}): MenuItem => ({ id, name, price: 100, isVeg: true, isAvailable: true, ...o });
const menu: Menu = {
  branch: { id: 'b1', name: 'Main', open: true, pickup: true, delivery: true },
  categories: [
    { id: 'c1', name: 'Starters', items: [dish('i1', 'Spicy Paneer'), dish('i2', 'Paneer Tikka'), dish('i3', 'Gobi', { isAvailable: false })] },
    { id: 'c2', name: 'Popular', items: [dish('i2', 'Paneer Tikka')] },
  ],
  combos: [{ id: 'k1', name: 'Family Meal', price: 500 }],
};
const past = (o: Partial<PhoneOrderPastLine>): PhoneOrderPastLine => ({
  menuItemId: 'i1', comboId: null, variantId: null, optionIds: [], options: null, quantity: 1, notes: null, name: 'Spicy Paneer', unitPrice: 100, available: true, ...o,
});
const draft = (o: Partial<Draft> = {}): Draft => ({
  ...emptyDraft('b1'), phone: '+91 98765-43210', callerName: ' Asha ', fulfillmentType: 'PICKUP', lines: addLine([], itemLine(dish('i1', 'Spicy Paneer'))), ...o,
});
const quote: PhoneOrderQuote = { subtotal: 100, discount: 0, delivery: 40, packing: 0, tax: 5, total: 145, minOrderShort: 0, gift: null, serviceable: true, distanceKm: 2, etaMin: 35, problems: [] };
const row = (o: Partial<PhoneOrderRow>): PhoneOrderRow => ({
  id: 'p1', orderId: 'o1', code: 'FL-1', branchId: 'b1', phone: '+919876543210', callerName: 'Asha', total: 145, itemsSummary: '1 Spicy Paneer', fulfillmentType: 'PICKUP',
  scheduledFor: null, stage: 'SENT', orderStatus: 'PAYMENT_PENDING', expiresAt: '2027-01-01T10:20:00Z', sendCount: 1, lastSentAt: null, openedAt: null, paidAt: null,
  link: 'l', message: 'm', whatsappUrl: 'w', smsUrl: 's', canAutoSend: { sms: false, whatsapp: false }, text: null, canEdit: true, canCancel: true, problem: null, refund: null, takenBy: { name: 'Ravi', role: 'ADMIN' }, ...o,
});

afterEach(() => vi.unstubAllGlobals());

describe('phone number', () => {
  it('accepts what people paste and refuses what is not a mobile number', () => {
    for (const s of ['9876543210', '+91 98765 43210', '09876543210', '0091-98765-43210', '(98765) 43210']) expect(mobileDigits(s)).toBe('9876543210');
    for (const s of ['', '98765', '1234567890', '+1 987 654 3210 99', '98765432101']) expect(mobileDigits(s)).toBeNull();
  });
});

describe('dishes', () => {
  it('adds to the same dish, but keeps one with a note apart', () => {
    const line = itemLine(dish('i1', 'Spicy Paneer'));
    const two = addLine(addLine([], line), line);
    expect(two.map((l) => l.quantity)).toEqual([2]);
    expect(addLine([{ ...two[0], notes: 'no onion' }], line)).toHaveLength(2);
    expect(addLine(two, { ...line, optionIds: ['x'] })).toHaveLength(2);
    expect(setQuantity(two, two[0].key, 0)).toEqual([]);
    expect(setQuantity(two, two[0].key, 99)[0].quantity).toBe(50);
  });

  it('finds by every word, best match first, each dish once', () => {
    expect(findItems(menu, 'paneer', null).map((i) => i.id)).toEqual(['i2', 'i1']);
    expect(findItems(menu, 'tik pan', null).map((i) => i.id)).toEqual(['i2']);
    expect(findItems(menu, '', 'c2').map((i) => i.id)).toEqual(['i2']);
  });

  it('names what cannot be ordered again', () => {
    const r = fromPastLines([past({ quantity: 2 }), past({ available: false, menuItemId: null, name: 'Old Curry', options: 'Full' }), past({ menuItemId: 'elsewhere', name: 'Other branch' })], menu);
    expect(r.lines.map((l) => [l.name, l.quantity])).toEqual([['Spicy Paneer', 2]]);
    expect(r.missing).toEqual(['Old Curry (Full)', 'Other branch']);
  });

  it('shows a sold-out dish that cannot be pressed', () => {
    const html = renderToStaticMarkup(createElement(MenuPanel, { menu, error: null, lines: [], searchRef: null, onItem: vi.fn(), onCombo: vi.fn(), onQuantity: vi.fn(), onRetry: vi.fn() }));
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Gobi(?:(?!<\/button>).)*Sold out/);
    expect(html).toContain('Family Meal');
  });
  it('a dish outside its hours says so, and how to order it when orders for later are allowed', () => {
    const show = (later: boolean) => renderToStaticMarkup(createElement(MenuPanel, {
      menu: { ...menu, branch: { ...menu.branch, later }, categories: [{ id: 'c1', name: 'Starters', items: [dish('i1', 'Idli', { isAvailable: false, notServed: 'Opens at 08:00 tomorrow' })] }] },
      error: null, lines: [], searchRef: null, onItem: vi.fn(), onCombo: vi.fn(), onQuantity: vi.fn(), onRetry: vi.fn(),
    }));
    expect(show(true)).toMatch(/Opens at 08:00 tomorrow/);
    expect(show(true)).not.toContain('Sold out');
    expect(show(true)).toContain('choose a set time');
    expect(show(false)).not.toContain('choose a set time');
  });
});

describe('request', () => {
  it('knows how far the draft is', () => {
    expect(furthestStep(draft({ callerName: '' }))).toBe('caller');
    expect(furthestStep(draft({ fulfillmentType: 'DELIVERY' }))).toBe('place');
    expect(furthestStep(draft({ lines: [] }))).toBe('items');
    expect(furthestStep(draft())).toBe('confirm');
  });

  it('prices delivery before there are dishes, and never asks again for a note', () => {
    expect(quoteInput(draft({ lines: [] }))).toBeNull();
    expect(quoteInput(draft({ lines: [], fulfillmentType: 'DELIVERY', addressId: 'a1' }))).toMatchObject({ addressId: 'a1', lines: [], phone: '+919876543210' });
    const d = draft();
    expect(JSON.stringify(quoteInput({ ...d, lines: [{ ...d.lines[0], notes: 'hot' }] }))).toBe(JSON.stringify(quoteInput(d)));
  });

  it('sends only what the server needs; an address left over from delivery stays out of a pickup', () => {
    const body = orderInput(draft({ addressId: 'a1' }));
    expect(body).toMatchObject({ phone: '+919876543210', callerName: 'Asha', fulfillmentType: 'PICKUP', lines: [{ menuItemId: 'i1', variantId: null, optionIds: [], quantity: 1 }] });
    expect(body.addressId).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('unitPrice');
  });

  it('needs a street and a pin for a new address', () => {
    const a = { label: 'Home', line1: '1 Lake Road', line2: '', city: 'Guntur', state: '', postalCode: '', country: 'IN', latitude: 16.3, longitude: 80.4 };
    expect(toPhoneAddress(a)).toMatchObject({ line1: '1 Lake Road', lat: 16.3, lng: 80.4 });
    expect(toPhoneAddress({ ...a, latitude: null })).toBeNull();
    expect(toPhoneAddress({ ...a, line1: ' ' })).toBeNull();
  });

  it('fills the form from an order that is being changed', () => {
    const { draft: d } = draftFromDetail({ phoneOrder: row({}), draft: { branchId: 'b2', fulfillmentType: 'DELIVERY', addressId: 'a1', address: { id: 'a1', label: 'Home', line: '1 Lake Road', lat: null, lng: null }, lines: [past({})], notes: null, scheduledFor: null, couponCode: 'X' } });
    expect(d).toMatchObject({ branchId: 'b2', addressLine: '1 Lake Road', couponCode: 'X', edit: { id: 'p1', code: 'FL-1' } });
    expect(quoteInput(d)).toMatchObject({ phoneOrderId: 'p1' });
  });
});

it('reads back number, dishes, address, total and time', () => {
  const d = draft({ fulfillmentType: 'DELIVERY', addressId: 'a1', addressLine: '1 Lake Road' });
  const r = readBack({ ...d, lines: [{ ...d.lines[0], quantity: 2, options: 'Full', notes: 'no onion' }] }, quote, 'Main');
  expect(r.before[0]).toBe('Asha, your number is 98765 43210.');
  expect(r.dishes).toEqual(['2 Spicy Paneer, Full, note: no onion']);
  expect(r.after.join(' ')).toMatch(/deliver to 1 Lake Road\. The total is ₹145\.00, with ₹40\.00 for delivery\. It takes about 35 minutes/);
  expect(readBack(d, { ...quote, gift: 'Sweet Lassi' }, 'Main').after[0]).toBe('You also get a free Sweet Lassi.');
});

describe('list', () => {
  it('announces a payment once, and nothing on the first look', () => {
    const rows = [row({ stage: 'PAID' })];
    expect(newlyPaid(null, rows)).toEqual([]);
    expect(newlyPaid(new Map([['p1', 'PAYING']]), rows)).toHaveLength(1);
    expect(newlyPaid(new Map([['p1', 'PAID']]), rows)).toEqual([]);
  });

  it('asks for a call only near the end and not while they pay', () => {
    const at = (min: number) => Date.parse('2027-01-01T10:20:00Z') - min * 60_000;
    expect([shouldCall(row({}), at(10)), shouldCall(row({}), at(4)), shouldCall(row({ stage: 'PAYING' }), at(4)), shouldCall(row({}), at(-1))]).toEqual([false, true, false, false]);
  });

  it('offers what fits the stage', () => {
    const html = (r: Partial<PhoneOrderRow>, place: string | null = null) => renderToStaticMarkup(createElement(StaffProvider, { value: { call: callFor('r1'), place } },
      createElement(LiveList, { rows: [row(r)], empty: { title: '', description: '' }, skew: 0, onRow: vi.fn(), onSend: vi.fn(), onEdit: vi.fn() })));
    expect(html({})).toContain('Taken by Ravi<');
    expect(html({ takenBy: { name: 'Meera', role: 'ADMIN_ASSIST' } })).toContain('Taken by Meera, admin assistant');
    expect(html({ stage: 'PAID' })).toContain('/admin/orders/o1');
    expect(html({ stage: 'PAID' }, 'Test Kitchen')).toContain('/platform/orders?q=FL-1'); // assistants cannot open /admin
    expect(html({})).toMatch(/Send again[\s\S]*More time[\s\S]*Edit[\s\S]*Cancel/);
    expect(html({})).toContain('tel:+919876543210');
    expect(html({ stage: 'PAYING', canEdit: false, canCancel: false })).not.toMatch(/More time|Edit|Cancel/);
    expect(html({ stage: 'PAID', orderStatus: 'PREPARING', canEdit: false, canCancel: false })).toMatch(/Paid, in the kitchen[\s\S]*Preparing[\s\S]*Open the order/);
  });

  it('writes the time left', () => expect([clock(545_000), clock(59_001), clock(7_200_000)]).toEqual(['9:05', '1:00', '2:00:00']));
});

describe('customer page', () => {
  const view = (state: PayView['state'], o: Partial<PayView> = {}) => ({ state, tracking: null, refund: null, ...o }) as PayView;

  it('shows the right screen', () => {
    expect(screenFor(view('OPEN'), 'idle')).toBe('pay');
    expect(screenFor(view('OPEN'), 'returned')).toBe('confirming');
    expect(screenFor(view('PAYING'), 'idle')).toBe('confirming');
    expect(screenFor(view('PAYING'), 'declined')).toBe('confirming'); // never a second payment
    expect(screenFor(view('PAID'), 'declined')).toBe('receipt');
    expect(screenFor(view('CHANGED'), 'idle')).toBe('updated');
    for (const s of ['EXPIRED', 'CANCELLED', 'NOT_MINE', 'UNAVAILABLE'] as const) expect(screenFor(view(s), 'idle')).toBe('closed');
  });

  it('asks often while confirming and stops when nothing can change', () => {
    const tracking = (status: string) => ({ status, label: '', readyAt: null, etaMin: null });
    expect(pollDelay(view('PAYING'), 'idle', 0)).toBe(3_000);
    expect(pollDelay(view('PAID', { tracking: tracking('PREPARING') }), 'idle', 0)).toBe(15_000);
    expect(pollDelay(view('PAID', { tracking: tracking('DELIVERED') }), 'idle', 0)).toBeNull();
    expect(pollDelay(view('EXPIRED'), 'idle', 0)).toBe(30_000);
    expect(pollDelay(view('NOT_MINE'), 'idle', 0)).toBeNull();
  });

  const browser = (search: string, storage: Partial<Storage>) => {
    const replaceState = vi.fn();
    vi.stubGlobal('window', { location: { search, pathname: '/pay' }, history: { state: null, replaceState } });
    vi.stubGlobal('sessionStorage', storage);
    return replaceState;
  };

  it('takes the token out of the address and still has it after a reload', () => {
    const kept = new Map<string, string>();
    const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
    const replaced = browser('?t=abc', storage);
    expect(takeToken()).toBe('abc');
    expect(replaced).toHaveBeenCalledWith(null, '', '/pay');
    browser('', storage);
    expect(takeToken()).toBe('abc');
  });

  it('leaves the address alone when the browser keeps nothing', () => {
    const replaced = browser('?t=abc', { setItem: () => { throw new Error('blocked'); } });
    expect(takeToken()).toBe('abc');
    expect(replaced).not.toHaveBeenCalled();
  });
});

it('keeps the draft for the same restaurant only', () => {
  const kept = new Map<string, string>();
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  saveDraft('r1', draft());
  expect(loadDraft('r1', ['b1'])?.callerName).toBe(' Asha ');
  expect(loadDraft('r2', ['b1'])).toBeNull();
  expect(loadDraft('r1', ['b9'])).toBeNull();
  expect(keptRestaurantId()).toBe('r1');
  clearDraft();
  expect([keptRestaurantId(), loadDraft('r1', ['b1'])]).toEqual([null, null]);
});

it('names the restaurant in every staff request', async () => {
  const fetched = vi.fn(async () => Response.json({}));
  vi.stubGlobal('fetch', fetched);
  const call = callFor('r1');
  await call('/x');
  await call('/x?branchId=b1');
  await call('/x', { body: { phone: '1' } });
  await call('/x', { method: 'PUT', body: { restaurantId: 'other' } });
  const sent = fetched.mock.calls as unknown as [string, RequestInit][];
  expect(sent.map(([url]) => url)).toEqual(['/x?restaurantId=r1', '/x?branchId=b1&restaurantId=r1', '/x', '/x']);
  expect(sent.slice(2).map(([, i]) => JSON.parse(i.body as string))).toEqual([{ phone: '1', restaurantId: 'r1' }, { restaurantId: 'r1' }]);
});

it('leaves no staff request that does not name the restaurant', () => {
  const dir = path.join(__dirname, '../../src/components/phone-orders');
  const direct = readdirSync(dir).filter((f) => /import \{[^}]*\bcall\b[^}]*\} from '.\/api'/.test(readFileSync(path.join(dir, f), 'utf8')));
  expect(direct.sort()).toEqual(['assistant-client.tsx', 'pay-client.tsx']); // the list of restaurants, and the customer's page
});

it('finds a restaurant by name, branch or city', () => {
  const all = [{ id: 'a', name: 'Test Kitchen', branches: [{ id: '1', name: 'Lake Road', city: 'Guntur' }] }, { id: 'b', name: 'Sample Grill', branches: [{ id: '2', name: 'Main', city: 'Guntur' }] }];
  const ids = (q: string) => findRestaurants(all, q).map((r) => r.id);
  expect([ids(''), ids('guntur'), ids('LAKE test'), ids('grill lake')]).toEqual([['a', 'b'], ['a', 'b'], ['a'], []]);
});

describe('who may open the pages', () => {
  const ROLES = ['ADMIN_ASSIST', 'SUPER_ADMIN', 'DEVELOPER', 'QA', 'GUEST', 'ADMIN', 'KITCHEN', 'RIDER', 'CUSTOMER', null];

  it('opens the platform page for admin assistants only', async () => {
    const opened = [];
    for (const role of ROLES) {
      h.role = role;
      if (await PlatformPage().then(() => true, () => false)) opened.push(role);
    }
    expect(opened).toEqual(['ADMIN_ASSIST']);
  });

  it('refuses everyone without a restaurant of their own on the admin page', async () => {
    for (const role of ROLES.filter((r) => r !== 'ADMIN' && r !== 'KITCHEN')) {
      h.role = role;
      await expect(AdminPage()).rejects.toMatchObject({ status: role ? 403 : 401 });
    }
  });

  it('refuses a kitchen login on the admin page', async () => {
    h.role = 'ADMIN'; // a global admin can still be only kitchen staff here
    h.member = 'KITCHEN';
    await expect(AdminPage()).rejects.toMatchObject({ status: 403 });
  });
});

describe('sending the link', () => {
  it('says whether the text went out, and puts the staff phone first when it did not', () => {
    const html = (o: Partial<PhoneOrderRow>) =>
      renderToStaticMarkup(createElement(StaffProvider, { value: { call: vi.fn(), place: null } }, createElement(SendPanel, { row: row({ canAutoSend: { sms: true, whatsapp: false }, ...o }), skew: 0, onRow: () => {} })));
    expect(html({ text: 'SENT' })).toMatch(/Text sent to .*98765 43210.*Send on WhatsApp.*Send the text again/);
    expect(html({ text: 'FAILED', sendCount: 0 })).toMatch(/The text was not sent\..*Send on WhatsApp.*Send the text message for me/);
    expect(html({ text: 'FAILED', sendCount: 1 })).toContain('went out another way');
    expect(html({ text: 'ENDED' })).toMatch(/no longer works.*Send the text message for me.*Send on WhatsApp/);
    expect(html({ text: null, canAutoSend: { sms: false, whatsapp: false } })).not.toContain('for me');
  });
});
