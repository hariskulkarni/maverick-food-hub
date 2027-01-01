import { describe, expect, it } from 'vitest';
import { batteryLevel, deviceReason, helpRank, signalState, type DeviceHealth } from '@/lib/rider-device';

const NOW = Date.parse('2027-01-01T12:00:00Z');
const ago = (s: number) => new Date(NOW - s * 1000).toISOString();
const ok: DeviceHealth = {
  model: 'X', osVersion: 'Android 14', appVersion: '1.3.0', network: 'CELLULAR', battery: 80, charging: false,
  locationPermission: 'ALWAYS', preciseLocation: true, gpsOn: true, powerSaver: false, batteryOptimised: false,
  notifications: true, queued: 0, outdated: false, at: ago(10),
};

describe('signal state', () => {
  it.each([[0, 'live'], [120, 'live'], [121, 'late'], [300, 'late'], [301, 'lost']])('%s seconds of silence is %s', (s, want) => {
    expect(signalState(ago(s), NOW)).toBe(want);
  });
  it('never heard from is lost; off duty is never lost', () => {
    expect(signalState(null, NOW)).toBe('lost');
    expect(signalState(ago(99_999), NOW, false)).toBe('off_duty');
  });
});

describe('the one main reason', () => {
  const faults: [string, Partial<DeviceHealth>][] = [
    ['gps_off', { gpsOn: false }],
    ['permission_denied', { locationPermission: 'DENIED' }],
    ['while_using', { locationPermission: 'WHILE_USING' }],
    ['approximate', { preciseLocation: false }],
    ['battery_optimised', { batteryOptimised: true }],
    ['power_saver', { powerSaver: true }],
    ['no_internet', { network: 'NONE' }],
    ['old_app', { outdated: true }],
    ['battery_low', { battery: 20 }],
  ];
  it('takes the first of the agreed order', () => {
    // From the last fault to the first: each one added wins over all before it. Two share a field.
    let d = ok;
    for (const [code, fault] of [...faults].reverse()) {
      d = { ...d, ...fault };
      expect(deviceReason(d, 'lost')?.code).toBe(code);
      expect(deviceReason({ ...ok, ...fault }, 'live')?.code).toBe(code);
    }
  });
  it('says silent only when nothing explains it, and nothing for a healthy or off-duty rider', () => {
    expect(deviceReason(ok, 'late')?.code).toBe('silent');
    expect(deviceReason(null, 'lost')?.code).toBe('silent');
    expect(deviceReason(ok, 'live')).toBeNull();
    expect(deviceReason({ ...ok, gpsOn: false }, 'off_duty')).toBeNull();
    expect(deviceReason(ok, 'off_duty', true)?.code).toBe('silent');
  });
  it('a field the app did not send is not a fault', () => {
    const unknown = Object.fromEntries(Object.keys(ok).map((k) => [k, null])) as unknown as DeviceHealth;
    expect(deviceReason(unknown, 'live')).toBeNull();
  });
});

it('battery: warn at 20, urgent at 10, not while charging', () => {
  expect([21, 20, 11, 10, 0].map((battery) => batteryLevel({ battery, charging: false }))).toEqual(['ok', 'low', 'low', 'urgent', 'urgent']);
  expect(batteryLevel({ battery: 5, charging: true })).toBe('ok');
});

it('who needs help first', () => {
  const rows = [
    { id: 'chose to stop', state: 'off_duty' as const },
    { id: 'fine', state: 'live' as const, device: ok },
    { id: 'setting', state: 'live' as const, device: { ...ok, powerSaver: true } },
    { id: 'battery', state: 'live' as const, device: { ...ok, battery: 9 } },
    { id: 'set offline', state: 'off_duty' as const, autoOffline: true, seenAt: ago(600) },
    { id: 'late', state: 'late' as const, device: ok },
    { id: 'no gps', state: 'live' as const, device: { ...ok, gpsOn: false } },
    { id: 'lost', state: 'lost' as const, device: ok },
  ];
  expect([...rows].sort((a, b) => helpRank(a, NOW) - helpRank(b, NOW)).map((r) => r.id)).toEqual([...rows].reverse().map((r) => r.id));
});
