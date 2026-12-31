/** The search box can be used without a mouse, sits on every screen that needs it, and no browser code calls a map search service. */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SearchBox } from '@/components/map/search-box';
import { FoundPlacePanel } from '@/components/map/found-place-panel';
import { nearestRiders, type FleetRider } from '@/lib/live-fleet';
import { zoneContains } from '@/server/delivery/geo-util';

const SRC = path.resolve(__dirname, '../../src');
const src = (rel: string) => fs.readFileSync(path.join(SRC, rel), 'utf8');

describe('SearchBox', () => {
  const html = renderToStaticMarkup(createElement(SearchBox, { onPick: () => {}, label: 'Find a place', onUseMyLocation: () => {} }));
  it('has a label, a list it controls and a status line', () => {
    const id = /<label for="([^"]+)"/.exec(html)![1]!;
    expect(html).toContain('>Find a place</label>');
    expect(html).toContain(`id="${id}"`);
    expect(html).toContain('role="combobox"');
    expect(html).toContain(`aria-controls="${id}-list"`);
    expect(html).toContain(`id="${id}-list" role="listbox"`);
    expect(html).toContain(`id="${id}-status" role="status"`);
    expect(html).toContain('Use my location');
  });
  it.each([
    'components/live-rider-fleet-map.tsx', 'components/branch-location-picker.tsx', 'components/address-picker.tsx',
    'app/admin/delivery-zones/zone-map-editor.tsx', 'app/admin/onboarding/steps/branch-step.tsx',
    'app/platform/surge-zones/surge-zones-client.tsx', 'app/platform/restaurants/new/wizard-client.tsx', 'app/(customer)/signup/restaurant/form.tsx',
  ])('is on %s', (file) => expect(src(file)).toContain('<SearchBox'));

  it('browser files never load the parser or call a map search service', () => {
    const files = (fs.readdirSync(SRC, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f));
    for (const f of files) {
      const text = src(f);
      if (!/^\s*['"]use client['"]/.test(text)) continue;
      expect(text, f).not.toMatch(/nominatim\.openstreetmap|photon\.komoot|geo\/parse-location/);
    }
    expect(src('lib/onboarding/validators.ts')).not.toContain('parse-location');
  });
});

describe('nearest riders', () => {
  const now = Date.now();
  const rider = (riderId: string, lat: number, extra: Partial<FleetRider> = {}): FleetRider => ({
    riderId, name: riderId, lat, lng: 77.6, at: new Date(now).toISOString(), seenAt: new Date(now).toISOString(), ...extra,
  });
  const riders = [
    rider('far', 13.5), rider('near', 12.91), rider('next', 12.95),
    rider('lost', 12.9, { seenAt: new Date(now - 10 * 60_000).toISOString() }), rider('test', 12.9, { isTest: true }),
    rider('d', 13.1), rider('e', 13.2), rider('f', 13.3),
  ];
  it('lists five at most, nearest first, without lost or test riders', () => {
    expect(nearestRiders(riders, { lat: 12.9, lng: 77.6 }, now).map((r) => r.rider.riderId)).toEqual(['near', 'next', 'd', 'e', 'f']);
  });
  it('shows distance and Google Maps links', () => {
    const html = renderToStaticMarkup(createElement(FoundPlacePanel, { place: { lat: 12.9, lng: 77.6, label: 'Cubbon Park' }, riders, onSelectRider: () => {} }));
    expect(html).toContain('1.1 km');
    expect(html).toContain('https://www.google.com/maps/search/?api=1&amp;query=12.9,77.6');
    expect(html).toContain('travelmode=two-wheeler');
    expect(html).toContain('https://www.google.com/maps/@?api=1&amp;map_action=pano&amp;viewpoint=12.9,77.6');
  });
});

it('zoneContains answers for each kind of zone', () => {
  const zone = { polygon: null, centerLat: null, centerLng: null, radiusKm: null, pincodes: [] };
  const at = { lat: 12.9, lng: 77.6 };
  expect(zoneContains({ ...zone, type: 'CIRCLE', centerLat: 12.91, centerLng: 77.6, radiusKm: 2 }, at)).toBe(true);
  expect(zoneContains({ ...zone, type: 'CIRCLE', centerLat: 13.9, centerLng: 77.6, radiusKm: 2 }, at)).toBe(false);
  expect(zoneContains({ ...zone, type: 'POLYGON', polygon: [[77, 12], [78, 12], [78, 13], [77, 13]] }, at)).toBe(true);
  expect(zoneContains({ ...zone, type: 'PINCODE', pincodes: ['560034'] }, { ...at, pincode: '560034' })).toBe(true);
  expect(zoneContains({ ...zone, type: 'PINCODE', pincodes: ['560034'] }, at)).toBe(false);
});
