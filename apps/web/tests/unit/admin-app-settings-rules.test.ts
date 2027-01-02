/** The settings rules of the Flavrly Admin app against the website's own sums. */
import { describe, expect, it } from 'vitest';
import * as app from '../../../admin-native/lib/settings-rules';
import { ringAreaKm2 } from '@/lib/geo/map-math';
import { DELIVERY_PRESETS, presetToZoneBody, previewFee } from '@/lib/onboarding/delivery-presets';
import { zoneContains } from '@/server/delivery/geo-util';

const square: app.LngLat[] = [[80.4, 16.3], [80.5, 16.3], [80.5, 16.4], [80.4, 16.4]];
const row = (p: Partial<app.ZoneRow>): app.ZoneRow => ({
  id: 'z', branchId: 'b', name: 'Zone', type: 'POLYGON', priority: 100, isActive: true, isDefault: false, polygon: square, centerLat: null, centerLng: null, radiusKm: null, pincodes: [],
  feeBrackets: [{ minSubtotal: 0, charge: 3050 }, { minSubtotal: 50000, charge: -1 }], distanceTiers: [{ uptoKm: 2.5, charge: 1000 }], minOrder: '149', etaMinutes: 30, ...p,
});

describe('settings rules of the admin app', () => {
  it('agrees with the website about areas and who is inside', () => {
    expect(app.ringAreaKm2(square)).toBeCloseTo(ringAreaKm2(square as never), 6);
    const zones = [row({}), row({ type: 'CIRCLE', polygon: null, centerLat: 16.35, centerLng: 80.45, radiusKm: 4 }), row({ type: 'PINCODE', polygon: null, pincodes: ['522002'] })];
    for (const z of zones) for (const at of [{ lat: 16.35, lng: 80.45 }, { lat: 16.39, lng: 80.49 }, { lat: 16.5, lng: 80.45 }, { lat: 16.5, lng: 80.6, pincode: '522002' }])
      expect(app.zoneContains(z, at), `${z.type} ${at.lat}`).toBe(zoneContains(z as never, at));
  });
  it('saves an untouched zone as it was', () => {
    const z = row({});
    expect(app.zoneBody(app.zoneForm(z, null), 'b')).toMatchObject({ feeBrackets: z.feeBrackets, distanceTiers: z.distanceTiers, minOrder: 149, etaMinutes: 30, polygon: square, priority: 100 });
  });
  it('refuses what cannot work', () => {
    const f = app.zoneForm(row({}), null);
    expect(app.zoneProblem(f, false)).toBeNull();
    expect(app.zoneProblem({ ...f, polygon: [square[0], square[2], square[1], square[3]] }, false)).toMatch(/cross/);
    expect(app.zoneProblem({ ...f, brackets: [] }, false)).toMatch(/delivery charge/);
    expect(app.zoneProblem({ ...f, brackets: [] }, true)).toBeNull();
    expect(app.zoneProblem({ ...f, brackets: [{ from: '0', charge: '', none: false }] }, false)).toMatch(/not complete/);
    expect(app.pinCodes('522002, 52200 522002')).toEqual({ good: ['522002'], bad: ['52200'] });
  });
  it('makes the same zone and the same charge from a preset', () => {
    for (const p of DELIVERY_PRESETS) {
      expect(app.presetBody(p.values, { id: 'b', lat: 16.3, lng: 80.4 }, 'x')).toEqual(presetToZoneBody(p.values, { id: 'b', latitude: 16.3, longitude: 80.4 }, 'x'));
      for (const km of [1, 4, 7, 9]) for (const order of [100, 400, 600]) expect(app.previewFee(p.values, km, order)).toEqual(previewFee(p.values, km, order));
    }
  });
  it('reads a week', () => {
    expect(app.weekText(app.weekOf([]))).toBe('Closed all week');
    expect(app.weekText(app.WEEK_PRESETS[0].week)).toMatch(/every day/);
    expect(app.weekText(app.WEEK_PRESETS[1].week)).toMatch(/closed on Monday/);
  });
});
