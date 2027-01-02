/** The sums behind the staff app's riders map. */
import { describe, expect, it } from 'vitest';
import {
  ageText, boundsOf, countRiders, dateFromTyped, dateToTyped, decodeLine, filterRiders, headingOf, kmBetween, kmText, LATE_MS, LOST_MS, matches, nearestRiders,
  NIGHT_ROADS, pinState, remaining, riderList, signalOf, slimStyle, zoneRing, type FleetRider, type Snapshot, type Zone,
} from '../../../admin-native/lib/map-core';
import { deviceFacts, deviceReason, type DeviceHealth } from '../../../admin-native/lib/map-device';
import * as website from '@/lib/rider-device';
import { inDirectory, RIDER_FILTERS, type DirectoryRider } from '../../../admin-native/lib/map-riders';
import { RIDER_SIGNAL_STALE_MS } from '@/lib/live-fleet';
import { haversineKm } from '@/lib/utils';

const now = Date.parse('2027-01-01T10:00:00Z');
const ago = (sec: number) => new Date(now - sec * 1000).toISOString();
const rider = (o: Partial<FleetRider> = {}): FleetRider => ({ riderId: 'r', name: 'Ravi', lat: 16.3, lng: 80.4, at: ago(5), seenAt: ago(5), status: 'IDLE', ...o });

describe('age of a position', () => {
  it('uses the website\'s limit', () => { expect(LATE_MS).toBe(RIDER_SIGNAL_STALE_MS); expect(LOST_MS).toBeGreaterThan(LATE_MS); });
  it('is live only when both the app and the GPS are fresh', () => {
    expect(signalOf(rider(), now)).toBe('live');
    expect(signalOf(rider({ at: ago(600) }), now)).toBe('late'); // the app talks, the GPS stands still
    expect(signalOf(rider({ seenAt: ago(121), at: ago(121) }), now)).toBe('late');
    expect(signalOf(rider({ seenAt: ago(301), at: ago(301) }), now)).toBe('lost');
    expect(signalOf({}, now)).toBe('lost');
  });
  it('an old position is never shown as free or busy', () => {
    expect(pinState(rider(), now)).toBe('free');
    expect(pinState(rider({ status: 'PENDING' }), now)).toBe('busy');
    expect(pinState(rider({ status: 'PICKED_UP', at: ago(130) }), now)).toBe('late');
  });
  it('never rounds an age to look newer, and a phone clock behind is not negative', () => {
    expect(ageText(ago(59), now)).toBe('59 sec ago');
    expect(ageText(ago(119), now)).toBe('1 min ago');
    expect(ageText(ago(7300), now)).toBe('2 h ago');
    expect(ageText(ago(-30), now)).toBe('0 sec ago');
  });
});

describe('the list', () => {
  const snap: Snapshot = {
    riders: [rider({ riderId: 'a', name: 'Anil' }), rider({ riderId: 'b', name: 'Bala', status: 'PICKED_UP', at: ago(400), seenAt: ago(400) }), rider({ riderId: 't', name: 'TEST · T', isTest: true })],
    customers: [], waiting: [{ riderId: 'w', name: 'Wasim', seenAt: ago(10) }],
  };
  const known = [
    { id: 'a', name: 'Anil', phone: '+91 00000 12345', isOnline: true, vehicle: 'AP 07 XY 1' },
    { id: 'o', name: 'Omar', phone: null, isOnline: false, vehicle: null },
  ];
  const list = riderList(snap, known, now, true);
  it('puts who needs a look first, and an off-duty rider has no position', () => {
    expect(list.map((r) => [r.id, r.state])).toEqual([['b', 'lost'], ['w', 'nogps'], ['a', 'free'], ['t', 'free'], ['o', 'off']]);
    expect(list.at(-1)!.live).toBeNull();
    expect(list.find((r) => r.id === 'a')!.phone).toBe('+91 00000 12345');
  });
  it('a restaurant learns only that its rider is on duty, not where', () => {
    const own = riderList({ riders: [], customers: [], waiting: [] }, known, now, false);
    expect(own.map((r) => [r.id, r.state, r.live])).toEqual([['a', 'duty', null], ['o', 'off', null]]);
  });
  it('filters, and counts without test riders', () => {
    const ids = (f: Parameters<typeof filterRiders>[1], q = '') => filterRiders(list, f, q).map((r) => r.id);
    expect(ids('free')).toEqual(['a', 't']);
    expect(ids('busy')).toEqual(['b']); // no signal, but still carrying an order
    expect(ids('signal')).toEqual(['b', 'w']);
    expect(ids('off')).toEqual(['o']);
    expect(countRiders(list, 'free')).toBe(1);
    expect(ids('all', 'ani')).toEqual(['a']);
  });
  it('searches by phone and plate', () => {
    const r = { name: 'Anil', phone: '+91 00000 12345', vehicle: 'AP 07 XY 1' };
    for (const q of ['2345', '00 123', 'ap07', 'ANIL', ' ']) expect(matches(r, q)).toBe(true);
    for (const q of ['99', 'block 234', 'zz']) expect(matches(r, q)).toBe(false);
  });
});

describe('geometry', () => {
  const a = { lat: 16.3, lng: 80.4 };
  it('agrees with the website on distance', () => { expect(kmBetween(a, { lat: 16.35, lng: 80.45 })).toBeCloseTo(haversineKm(a, { lat: 16.35, lng: 80.45 }), 2); });
  it('writes distances', () => { expect([kmText(0.346), kmText(0.999), kmText(2.34)]).toEqual(['350 m', '1.0 km', '2.3 km']); });
  it('knows the heading, and none for a shake of the GPS', () => {
    expect(headingOf(a, { lat: 16.31, lng: 80.4 })).toBeCloseTo(0);
    expect(headingOf(a, { lat: 16.3, lng: 80.41 })).toBeCloseTo(90, 0);
    expect(headingOf(a, { lat: 16.29, lng: 80.4 })).toBeCloseTo(180);
    expect(headingOf(a, { lat: 16.30001, lng: 80.4 })).toBeNull();
  });
  it('decodes a line', () => {
    expect(decodeLine('_p~iF~ps|U_ulLnnqC_mqNvxq`@')).toEqual([{ lat: 38.5, lng: -120.2 }, { lat: 40.7, lng: -120.95 }, { lat: 43.252, lng: -126.453 }]);
    expect(decodeLine('')).toEqual([]);
  });
  it('cuts off what the rider has already ridden', () => {
    const line = [a, { lat: 16.31, lng: 80.4 }, { lat: 16.32, lng: 80.4 }];
    const r = remaining(line, { lat: 16.315, lng: 80.4 });
    expect(r.km).toBeCloseTo(0.556, 2);
    expect(r.offKm).toBeCloseTo(0);
    expect(r.line.at(-1)).toEqual(line[2]);
    expect(remaining(line, { lat: 16.315, lng: 80.41 }).offKm).toBeGreaterThan(1);
  });
  it('makes a box that is never a point', () => {
    expect(boundsOf([])).toBeNull();
    const [w, s, e, n] = boundsOf([a])!;
    expect(e - w).toBeCloseTo(0.015);
    expect(n - s).toBeCloseTo(0.015);
  });
});

it('the map style gets readable roads and loses borders and 3D buildings', () => {
  const out = slimStyle({ layers: [{ id: 'highway_minor', type: 'line', paint: { 'line-width': 2 } }, { id: 'road_minor_casing', type: 'line' }, { id: 'b', type: 'line', 'source-layer': 'boundary' }, { id: '3d', type: 'fill-extrusion' }, { id: 'water', type: 'fill' }] });
  expect(out.layers.map((l) => l.id)).toEqual(['highway_minor', 'road_minor_casing', 'water']);
  expect(out.layers[0]!.paint).toEqual({ 'line-width': 2, ...NIGHT_ROADS.highway_minor });
  expect(out.layers[1]!.paint).toBeTruthy();
});

it('reads a date as people write it here, and refuses one that does not exist', () => {
  expect(dateFromTyped('2/4/1999')).toBe('1999-04-02');
  expect(dateFromTyped('02-04-1999')).toBe('1999-04-02');
  for (const bad of ['31/02/1999', '1999-04-02', '4/13/1999', '', '2/4/99']) expect(dateFromTyped(bad)).toBeNull();
  expect(dateFromTyped(dateToTyped('1999-04-02'))).toBe('1999-04-02');
});

describe('the platform list', () => {
  const row = (o: { user?: Partial<DirectoryRider['user']> } & Partial<Omit<DirectoryRider, 'user'>> = {}): DirectoryRider => ({
    id: 'x', active: true, isOnline: false, currentLoad: 0, rating: null, totalDeliveries: 0, vehicleType: 'BIKE', vehicleNumber: null, approvedAt: '2026-01-01', branch: null, training: { missing: 0, overdue: 0, titles: [] },
    ...o, user: { id: 'u', name: 'A', phone: null, suspendedAt: null, deletedAt: null, isTestAccount: false, ...o.user },
  });
  const on = (r: DirectoryRider) => RIDER_FILTERS.map((f) => f.id).filter((f) => inDirectory(r, f));
  it('uses the website\'s filters', () => {
    expect(on(row())).toEqual(['ACTIVE', 'OFFLINE', 'ALL']);
    expect(on(row({ isOnline: true, training: { missing: 1, overdue: 0, titles: [] } }))).toEqual(['ACTIVE', 'ONLINE', 'TRAINING', 'ALL']);
    expect(on(row({ active: false, approvedAt: null }))).toEqual(['UNAPPROVED', 'ALL']);
    expect(on(row({ active: false, user: { suspendedAt: 'x' } }))).toEqual(['SUSPENDED', 'ALL']);
    expect(on(row({ active: false, user: { suspendedAt: 'x', deletedAt: 'x' } }))).toEqual(['ALL']);
  });
});

describe('phone status', () => {
  const ok: DeviceHealth = { model: 'M1', osVersion: 'Android 14', appVersion: '1.3.2', network: 'WIFI', battery: 80, charging: false, locationPermission: 'ALWAYS', preciseLocation: true, gpsOn: true, powerSaver: false, batteryOptimised: false, notifications: true, queued: 0, outdated: false, at: ago(5) };
  it('says the same as the website for every fault', () => {
    const faults: Partial<DeviceHealth>[] = [{}, { gpsOn: false }, { locationPermission: 'DENIED' }, { locationPermission: 'WHILE_USING' }, { preciseLocation: false }, { batteryOptimised: true }, { powerSaver: true }, { network: 'NONE' }, { outdated: true }, { battery: 20 }, { battery: 20, charging: true }, { battery: 21 }, { gpsOn: false, battery: 5 }];
    for (const d of [null, ...faults.map((f) => ({ ...ok, ...f }))]) for (const state of ['live', 'late', 'lost'] as const) {
      const w = website.deviceReason(d, state);
      expect(deviceReason(d, state === 'live')).toEqual(w && { text: w.text, action: w.action });
    }
  });
  it('marks what needs a look and leaves out what the phone did not say', () => {
    expect(deviceFacts(ok).filter((f) => f.bad)).toEqual([]);
    const facts = deviceFacts({ ...ok, battery: 9, network: null, locationPermission: null, powerSaver: true });
    expect(facts.filter((f) => f.bad).map((f) => f.label)).toEqual(['Battery', 'Power saver']);
    expect(facts.map((f) => f.label)).not.toContain('Network');
    expect(facts.map((f) => f.label)).not.toContain('Location permission');
    expect(facts.find((f) => f.label === 'Points waiting')!.value).toBe('0');
  });
  it('reaches the platform list, and never a restaurant\'s', () => {
    const snap: Snapshot = { riders: [rider({ riderId: 'a', device: { ...ok, gpsOn: false } })], customers: [], waiting: [{ riderId: 'w', device: null }] };
    expect(riderList(snap, [], now, true).map((r) => r.reason?.text)).toEqual([undefined, 'The phone location switch is off']);
    for (const r of riderList(snap, [], now, false)) { expect(r).not.toHaveProperty('device'); expect(r).not.toHaveProperty('reason'); }
  });
});

describe('last places', () => {
  const last = ['a', 'o', 'x'].map((riderId) => ({ riderId, name: riderId, lat: 16, lng: 80, at: ago(7300) }));
  const snap: Snapshot = { riders: [rider({ riderId: 'a' })], customers: [], waiting: [] };
  const known = [{ id: 'o', name: 'Omar', phone: null, isOnline: false, vehicle: null }];
  it('only for who is off duty, and never as a live position', () => {
    const list = riderList(snap, known, now, true, last);
    expect(list.map((r) => [r.id, r.state, r.live !== null, r.last?.at])).toEqual([['a', 'free', true, undefined], ['o', 'off', false, ago(7300)], ['x', 'off', false, ago(7300)]]);
    expect(nearestRiders(list, { lat: 16, lng: 80 }).map((n) => n.rider.id)).toEqual(['a']);
  });
  it('never for a restaurant', () => { expect(riderList(snap, known, now, false, last).every((r) => !r.last)).toBe(true); });
});

it('nearest riders: fresh positions only, nearest first, no test or paused riders', () => {
  const list = riderList({ customers: [], waiting: [], riders: [rider({ riderId: 'far', lat: 16.4 }), rider({ riderId: 'near' }), rider({ riderId: 'old', at: ago(400), seenAt: ago(400) }), rider({ riderId: 't', isTest: true }), rider({ riderId: 's', suspended: true })] }, [], now, true);
  expect(nearestRiders(list, { lat: 16.3, lng: 80.4 }).map((n) => n.rider.id)).toEqual(['near', 'far']);
});

describe('zones', () => {
  const zone = (o: Partial<Zone>): Zone => ({ id: 'z', name: 'Z', branchId: 'b', type: 'POLYGON', polygon: null, centerLat: null, centerLng: null, radiusKm: null, ...o });
  it('a polygon is closed', () => { expect(zoneRing(zone({ polygon: [[80, 16], [81, 16], [81, 17]] }))).toEqual([[80, 16], [81, 16], [81, 17], [80, 16]]); });
  it('a circle keeps its radius all round', () => {
    const ring = zoneRing(zone({ type: 'CIRCLE', centerLat: 16.3, centerLng: 80.4, radiusKm: 5 }))!;
    expect(ring[0]).toEqual(ring.at(-1));
    for (const [lng, lat] of ring) expect(kmBetween({ lat: 16.3, lng: 80.4 }, { lat, lng })).toBeCloseTo(5, 1);
  });
  it('without an area there is nothing to draw', () => { for (const z of [zone({}), zone({ type: 'PINCODE' }), zone({ type: 'CIRCLE' })]) expect(zoneRing(z)).toBeNull(); });
});
