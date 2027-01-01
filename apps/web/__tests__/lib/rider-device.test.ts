import { describe, expect, it, vi } from 'vitest';
import { batteryLevel, deviceReason, helpRank, signalState, sortRiders, type DeviceHealth } from '@/lib/rider-device';
import { splitAtGaps } from '@/lib/rider-replay';
import { signalGaps } from '@/server/rider-insights/path';
import type { FleetRider } from '@/lib/live-fleet';

vi.mock('leaflet', () => ({ default: {} }));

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

it('the rider list: needs help first, by work, by name', () => {
  const r = (riderId: string, name: string, over: Partial<FleetRider>): FleetRider => ({ riderId, name, lat: 1, lng: 1, at: ago(5), seenAt: ago(5), status: 'IDLE', ...over }) as FleetRider;
  const riders = [r('1', 'Chitra', {}), r('2', 'Anil', { status: 'PICKED_UP' }), r('3', 'Bala', { seenAt: ago(900) })];
  const names = (s: 'help' | 'work' | 'name') => sortRiders(riders, s, NOW).map((x) => x.name);
  expect(names('help')).toEqual(['Bala', 'Anil', 'Chitra']);
  expect(names('work')).toEqual(['Anil', 'Bala', 'Chitra']);
  expect(names('name')).toEqual(['Anil', 'Bala', 'Chitra']);
});

it('measured length adds up the parts; fewer than two points is nothing', async () => {
  const { lengthKm } = await import('@/components/map/measure-tool');
  const a = { lat: 17, lng: 78 }, b = { lat: 17.01, lng: 78 };
  expect(lengthKm([])).toBe(0);
  expect(lengthKm([a])).toBe(0);
  expect(lengthKm([a, b])).toBeCloseTo(1.11, 1);
  expect(lengthKm([a, b, a])).toBeCloseTo(2 * lengthKm([a, b]), 6);
});

it('a saved map view with anything odd falls back to the default', async () => {
  const { readView } = await import('@/components/live-tracking/live-platform-client');
  const fallback = readView(null, []);
  for (const bad of ['{', '5', '[]', '{"status":"X","branchId":"gone","layers":{"trails":"yes"},"sort":"z"}']) expect(readView(bad, ['b1'])).toEqual(fallback);
  expect(readView('{"status":"IDLE","branchId":"b1","layers":{"trails":true},"sort":"name"}', ['b1']))
    .toEqual({ status: 'IDLE', branchId: 'b1', layers: { ...fallback.layers, trails: true }, sort: 'name' });
});

it('the replay breaks the way at each silence, also when points were thinned out', () => {
  const p = (min: number) => ({ lat: 17, lng: 78, t: min * 60_000 });
  const all = [p(0), p(1), p(2), p(7), p(8), p(20)];
  const gaps = signalGaps(all);
  expect(gaps).toEqual([[120_000, 420_000], [480_000, 1_200_000]]);
  expect(splitAtGaps(all, gaps).map((part) => part.length)).toEqual([3, 2, 1]);
  expect(splitAtGaps([p(0), p(8), p(20)], gaps).map((part) => part.length)).toEqual([1, 1, 1]);
  expect(splitAtGaps([], gaps)).toEqual([]);
});
