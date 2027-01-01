import { describe, it, expect, vi } from 'vitest';
const routeDistance = vi.hoisted(() => vi.fn());
vi.mock('@/server/geo/routing', () => ({ routeDistance }));
vi.mock('@/server/db', () => ({ prisma: {} }));

import { BRANCH_NOT_ON_MAP, chooseDiscounts, OUT_OF_RANGE, PIN_REQUIRED, radiusRefusal } from '@/server/checkout-rules';
import { stageEtaMinutes } from '@/app/(customer)/orders/[id]/stage-eta';

const offer = (id: string, amountOff: number, stackable: boolean) => ({ offer: { id, name: id, stackable }, result: { amountOff, breakdown: {} } }) as any;
const coupon = (value: number) => ({ flatOff: value });
const ids = (r: { offers: { id: string }[] }) => r.offers.map((o) => o.id);

describe('chooseDiscounts', () => {
  it('stackable offers combine', () => {
    expect(ids(chooseDiscounts({ subtotal: 500, auto: [offer('a', 50, true)], typed: offer('t', 40, true), coupon: null }))).toEqual(['a', 't']);
  });
  it('a non-stackable offer never combines: the better one wins, a tie goes to the typed code', () => {
    const pick = (a: number, t: number) => ids(chooseDiscounts({ subtotal: 500, auto: [offer('a', a, true)], typed: offer('t', t, false), coupon: null }));
    expect(pick(50, 80)).toEqual(['t']);
    expect(pick(80, 50)).toEqual(['a']);
    expect(pick(50, 50)).toEqual(['t']);
  });
  it('a coupon is never added on top of an offer', () => {
    const better = chooseDiscounts({ subtotal: 500, auto: [offer('a', 50, true)], typed: null, coupon: coupon(90) });
    expect(better.offers).toEqual([]);
    expect(better.coupon).toBeTruthy();
    const worse = chooseDiscounts({ subtotal: 500, auto: [offer('a', 50, true)], typed: null, coupon: coupon(10) });
    expect(ids(worse)).toEqual(['a']);
    expect(worse.coupon).toBeNull();
  });
});

describe('radiusRefusal', () => {
  const branch = { latitude: 17.4, longitude: 78.4, serviceRadiusKm: 5 };
  it('refuses a distance over the radius, and a branch or address that is not on the map', async () => {
    routeDistance.mockResolvedValue({ distanceKm: 6 });
    expect(await radiusRefusal(branch, { latitude: 17.5, longitude: 78.5 })).toBe(OUT_OF_RANGE);
    routeDistance.mockResolvedValue({ distanceKm: 4 });
    expect(await radiusRefusal(branch, { latitude: 17.41, longitude: 78.41 })).toBeNull();
    expect(await radiusRefusal(branch, { latitude: null, longitude: null })).toBe(PIN_REQUIRED);
    expect(await radiusRefusal({ ...branch, latitude: null }, { latitude: 17.41, longitude: 78.41 })).toBe(BRANCH_NOT_ON_MAP);
    expect(await radiusRefusal({ ...branch, latitude: 0, longitude: 0 }, { latitude: 17.41, longitude: 78.41 })).toBe(BRANCH_NOT_ON_MAP);
  });
});

describe('stageEtaMinutes', () => {
  const now = Date.parse('2026-12-28T12:00:00Z');
  const at = (status: string, minsAgo: number, extra = {}) =>
    stageEtaMinutes({ status, statusEvents: [{ status, createdAt: new Date(now - minsAgo * 60_000).toISOString() }], ...extra }, now);
  it('shows a time only for an accepted order whose estimate has not passed', () => {
    expect(at('RECEIVED', 1)).toBeNull();
    expect(at('ACCEPTED', 1)).toBeGreaterThan(0);
    expect(at('ACCEPTED', 500)).toBeNull();
    expect(at('ACCEPTED', 1, { scheduledFor: '2026-12-29T12:00:00Z' })).toBeNull();
    expect(at('DELIVERED', 1)).toBeNull();
  });
  it('is never earlier than the food, and only for deliveries', () => {
    const ready = (m: number) => ({ estimatedReadyAt: new Date(now + m * 60_000).toISOString() });
    expect(at('PREPARING', 20, ready(40))).toBe(57);
    expect(at('PREPARING', 1, ready(-1))).toBeNull(); // the kitchen is late: no invented time
    expect(at('READY', 1, ready(-5))).toBe(16);
    expect(at('PREPARING', 1, { ...ready(10), fulfillmentType: 'PICKUP' })).toBeNull();
  });
});
