/** The rider phone app has no test runner of its own, so its phone-free tracking rules are tested here. */
import { describe, expect, it } from 'vitest';
import { LOCATION_NOTICE, makerSteps, phoneProblems, savesBattery, sharesPhoneState, standsStill, updatesStep } from '../../../rider-native/lib/tracking-core';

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

  it('changes the settings of the tracking only with the app open', () => {
    const step = (started: boolean, sameSettings: boolean, background: boolean) => updatesStep({ started, sameSettings, background });
    expect(step(true, false, true)).toBe('keep'); // accepted, delivered or battery low, phone in the pocket
    expect(step(true, false, false)).toBe('start');
    expect(step(true, true, false)).toBe('keep');
    expect(step(false, false, false)).toBe('start');
    expect(step(false, false, true)).toBe('keep'); // refused by Android anyway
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

describe('rider app: phone check', () => {
  it('names the problems, the most important first', () => {
    const all = { gpsOn: false, locationPermission: 'WHILE_USING', preciseLocation: false, batteryOptimised: true, powerSaver: true, internet: false, notifications: false } as const;
    expect(phoneProblems(all)).toEqual(['gps', 'permission', 'precise', 'battery', 'power-saver', 'internet', 'notifications']);
    const good = { gpsOn: true, locationPermission: 'ALWAYS', preciseLocation: true, batteryOptimised: false, powerSaver: false, internet: true, notifications: true } as const;
    expect(phoneProblems(good)).toEqual([]);
    expect(phoneProblems({})).toEqual([]); // the phone said nothing
  });

  it('finds the battery steps of the phone maker', () => {
    for (const model of ['Xiaomi 2201117TI', 'POCO M4', 'OPPO CPH2385', 'vivo V2111', 'samsung SM-A515F', 'realme RMX3241', 'OnePlus CPH2467'])
      expect(makerSteps(model), model).toHaveLength(2);
    expect(makerSteps('Google Pixel 7')).toBeNull();
  });
});
