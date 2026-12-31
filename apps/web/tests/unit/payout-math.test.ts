import { describe, expect, it } from 'vitest';
import { cancelledTripPay, computeFromRule, deliveryExtras } from '@/lib/payout-math';

const quiet = new Date('2026-12-30T10:00:00+05:30'); // Wednesday morning: no time bonus
const rule = {
  baseAmount: 30, perKmAmount: 5, firstKmIncluded: 1, longDistanceThresholdKm: 5, longDistanceBonusPerKm: 2, perMinuteAmount: 1,
  waitTimeStartMin: 10, waitTimePerMin: 1, cancellationPayPct: 50, dailyTripBonusThreshold: 3, dailyTripBonusAmount: 100,
  minimumPerDelivery: 0, maxPerDelivery: 0,
};
const trip = { distanceKm: 2, placedAt: quiet, subtotal: 400 };

describe('computeFromRule', () => {
  it('pays every km after the first, with the long-distance bonus on top', () => {
    const b = computeFromRule(rule, { ...trip, distanceKm: 8 });
    expect([b.perKmAmount, b.longDistanceAmount, b.payout]).toEqual([35, 6, 71]);
  });
  it('a longer trip never pays less when no long-distance bonus is set', () => {
    const pay = (km: number) => computeFromRule({ ...rule, longDistanceBonusPerKm: 0 }, { ...trip, distanceKm: km }).payout;
    expect(pay(8)).toBeGreaterThan(pay(5));
  });
  it('pays a milestone only on the trip that reaches it, above the per-trip maximum', () => {
    const capped = { ...rule, maxPerDelivery: 30 };
    expect(computeFromRule(capped, { ...trip, riderTripsTodayBeforeThis: 2 }).payout).toBe(130);
    expect(computeFromRule(capped, { ...trip, riderTripsTodayBeforeThis: 3 }).payout).toBe(30);
    expect(computeFromRule({ ...capped, dailyTripBonusThreshold: 1 }, trip).payout).toBe(30); // count unknown
  });
});

describe('deliveryExtras', () => {
  it('adds waiting after the free minutes and minutes on the road', () => {
    expect(deliveryExtras(rule, { ...trip, waitMinutes: 25, activeMinutes: 20 }, 35)).toBe(35);
    expect(deliveryExtras(rule, { ...trip, waitMinutes: 9 }, 35)).toBe(0);
  });
  it('stops at the per-trip maximum and never takes away what was promised', () => {
    const capped = { ...rule, maxPerDelivery: 50 };
    expect(deliveryExtras(capped, { ...trip, activeMinutes: 60 }, 45)).toBe(5);
    expect(deliveryExtras(capped, { ...trip, activeMinutes: 60 }, 80)).toBe(0);
    expect(deliveryExtras(capped, { ...trip, activeMinutes: 60, riderTripsTodayBeforeThis: 2 }, 80)).toBe(100);
  });
  it('counts towards the guaranteed minimum instead of on top of it', () => {
    expect(deliveryExtras({ ...rule, minimumPerDelivery: 60 }, { ...trip, activeMinutes: 10 }, 60)).toBe(0);
  });
  it('counts at most three hours, so an order closed the next day does not pay for the night', () => {
    expect(deliveryExtras(rule, { ...trip, activeMinutes: 1000 }, 35)).toBe(180);
  });
});

it('pays the rule\'s share of the base for a trip cancelled after pickup', () => {
  expect([cancelledTripPay(rule), cancelledTripPay({ ...rule, cancellationPayPct: 0 }), cancelledTripPay(null)]).toEqual([15, 0, 15]);
});
