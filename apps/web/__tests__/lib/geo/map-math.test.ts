import { describe, it, expect } from 'vitest';
import { byTravelTime, etaRangeText, groupByCell, headingOf, kmText, largestRing, readViewHash, remainingLine, ringAreaKm2, viewHash } from '@/lib/geo/map-math';

const p = (lat: number, lng: number) => ({ lat, lng });

it('arrival time is a range, wider for an estimate', () => {
  expect(etaRangeText(10)).toBe('9–13 min');
  expect(etaRangeText(10, true)).toBe('8–15 min');
  expect(etaRangeText(1)).toBe('1–3 min');
});

it('distance text', () => expect([kmText(0.42), kmText(2.34)]).toEqual(['420 m', '2.3 km']));

it('a link to a map view comes back the same, and anything else is ignored', () => {
  expect(viewHash(15, p(16.30671, -80.4365))).toBe('#map=15/16.30671/-80.43650');
  expect(readViewHash('#map=15/16.30671/-80.43650')).toEqual({ zoom: 15, lat: 16.30671, lng: -80.4365 });
  for (const bad of ['', '#top', '#map=15/16.3', '#map=99/16.3/80.4', '#map=15/95/80.4', '#map=15/16.3/80.4<b>']) expect(readViewHash(bad)).toBeNull();
});

describe('remainingLine', () => {
  const line = [p(16.3, 80.4), p(16.3, 80.41), p(16.31, 80.41)];
  it('starts at the nearest point of the line and drops what is behind', () => {
    const r = remainingLine(line, p(16.3001, 80.405));
    expect(r.line).toHaveLength(3);
    expect(r.line[0]!.lng).toBeCloseTo(80.405, 5);
    expect(r.line[0]!.lat).toBeCloseTo(16.3, 5);
    expect(r.offM).toBeCloseTo(11, 0);
    expect(remainingLine(line, p(16.305, 80.41)).line).toHaveLength(2);
  });
  it('tells when the rider left the route, and copes with empty and repeated points', () => {
    expect(remainingLine(line, p(16.32, 80.42)).offM).toBeGreaterThan(1000);
    expect(remainingLine([], p(1, 1))).toEqual({ line: [p(1, 1)], offM: 0 });
    expect(remainingLine([p(1, 1), p(1, 1)], p(1, 1)).offM).toBe(0);
  });
});

it('heading: compass degrees, nothing for GPS noise', () => {
  expect(headingOf(p(16, 80), p(16.01, 80))).toBe(0);
  expect(headingOf(p(16, 80), p(16, 80.01))).toBe(90);
  expect(headingOf(p(16, 80), p(16, 79.99))).toBe(270);
  expect(headingOf(p(16, 80), p(16.00001, 80))).toBeNull();
});

it('groups points in the same square', () => {
  const groups = groupByCell([{ x: 1, y: 1 }, { x: 60, y: 60 }, { x: 71, y: 1 }], 70);
  expect(groups.map((g) => g.length)).toEqual([2, 1]);
});

it('nearest riders: soonest first, unknown times last by distance', () => {
  const rows = [{ id: 'a', km: 1, min: 9 }, { id: 'b', km: 3, min: 6 }, { id: 'c', km: 5 }, { id: 'd', km: 4 }];
  expect(byTravelTime(rows).map((r) => r.id)).toEqual(['b', 'a', 'd', 'c']);
});

it('area and the largest outer ring', () => {
  const square: [number, number][] = [[80, 16], [80.01, 16], [80.01, 16.01], [80, 16.01], [80, 16]];
  const small: [number, number][] = [[81, 16], [81.001, 16], [81.001, 16.001], [81, 16]];
  expect(ringAreaKm2(square.slice(0, 4))).toBeCloseTo(1.112 * 1.112 * Math.cos((16 * Math.PI) / 180), 2);
  expect(largestRing({ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: [[small], [square]] } })).toEqual(square.slice(0, 4));
  expect(largestRing({ type: 'Polygon', coordinates: [square] })).toHaveLength(4);
  expect(largestRing(null)).toBeNull();
});
