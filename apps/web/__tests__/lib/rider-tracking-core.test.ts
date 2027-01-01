/** The rider phone app has no test runner of its own, so its phone-free tracking rules are tested here. */
import { describe, expect, it } from 'vitest';
import { LOCATION_NOTICE, savesBattery, sharesPhoneState, standsStill } from '../../../rider-native/lib/tracking-core';

const HERE = { lat: 16.3, lng: 80.44 };
/** This many metres north of HERE. */
const north = (m: number) => ({ lat: HERE.lat + m / 111_195, lng: HERE.lng });

describe('rider app: what is sent', () => {
  it('sends phone settings only to a server that knows them, after the notice that names them', () => {
    expect(sharesPhoneState(2, LOCATION_NOTICE)).toBe(true);
    expect(sharesPhoneState(0, LOCATION_NOTICE)).toBe(false);
    expect(sharesPhoneState(2, null)).toBe(false);
    expect(sharesPhoneState(2, '2026-12-29')).toBe(false);
  });

  it('uses the lighter pace below 20 percent, not while charging or when the level is unknown', () => {
    expect([19, 20, undefined].map((b) => savesBattery(b, false))).toEqual([true, false, false]);
    expect(savesBattery(5, true)).toBe(false);
  });

  it('a rider who stands still is heard well inside the 2-minute window, also with one lost position', () => {
    for (const every of [30_000, 50_000]) {
      let last = { ...HERE, at: 0 };
      let longest = 0;
      for (let now = every; now < 3_600_000; now += every) {
        if (standsStill(last, [north(10)], now)) continue;
        longest = Math.max(longest, now - last.at);
        last = { ...HERE, at: now };
      }
      expect(longest).toBeLessThanOrEqual(60_000);
      expect(longest + every).toBeLessThan(120_000);
    }
  });

  it('sends at once after a move, without an earlier message, and after the clock went back', () => {
    const last = { ...HERE, at: 100_000 };
    expect(standsStill(last, [north(10)], 110_000)).toBe(true);
    expect(standsStill(last, [north(10), north(80)], 110_000)).toBe(false);
    expect(standsStill(null, [HERE], 110_000)).toBe(false);
    expect(standsStill(last, [HERE], 90_000)).toBe(false);
  });
});
