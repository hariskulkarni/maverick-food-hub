/** Zones out of a file somebody else made: only clean areas in India get through, and what is left out is said. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SaxesParser } from 'saxes';
import { MAX_ZONE_POINTS, readZoneFile, zonesToGeoJson } from '@/lib/geo/zone-file';

type Pt = [number, number];
const square: Pt[] = [[80.4, 16.3], [80.45, 16.3], [80.45, 16.35], [80.4, 16.35]];
const polygon = (name: string, ...rings: unknown[]) => ({ type: 'Feature', properties: { name }, geometry: { type: 'Polygon', coordinates: rings } });
const read = (...features: unknown[]) => readZoneFile(JSON.stringify({ type: 'FeatureCollection', features }));

it('what is exported comes back the same; pincode zones have no area and stay out', () => {
  const none = { polygon: null, centerLat: null, centerLng: null, radiusKm: null };
  const zones = [
    { ...none, name: 'Town', type: 'POLYGON' as const, polygon: square },
    { ...none, name: 'Near', type: 'CIRCLE' as const, centerLat: 16.3, centerLng: 80.4, radiusKm: 3 },
  ];
  const file = zonesToGeoJson([...zones, { ...none, name: 'Pins', type: 'PINCODE' }]);
  expect(file.features[0]!.geometry.coordinates).toEqual([[...square, square[0]]]);
  expect(readZoneFile(JSON.stringify(file))).toEqual({ zones, problems: [] });
});

describe('GeoJSON checks', () => {
  const circle = (n: number): Pt[] => Array.from({ length: n }, (_, i) => [80.4 + 0.05 * Math.cos((2 * Math.PI * i) / n), 16.3 + 0.05 * Math.sin((2 * Math.PI * i) / n)]);
  it.each([
    ['swapped', [square.map(([lng, lat]) => [lat, lng])], 'the wrong way round'],
    ['outside India', [square.map(([lng, lat]) => [lng - 80, lat])], 'not completely inside India'],
    ['a line', [square.slice(0, 2)], 'fewer than 3 corners'],
    ['tiny', [square.map(([lng, lat]) => [80 + lng / 1e6, 16 + lat / 1e6])], 'too small'],
    ['a bow tie', [[square[0], square[2], square[1], square[3]]], 'cross each other'],
    ['a hole', [square, square], 'has a hole'],
    ['text', [[['80.4', '16.3'], ...square]], 'no readable corners'],
    ['no corners', [], 'no readable corners'],
    ['too many corners', [circle(MAX_ZONE_POINTS + 1)], 'more than 2000 corners'],
  ])('leaves out %s and says why', (_, rings, why) => {
    const { zones, problems } = read(polygon('Bad', ...rings), polygon('Good', square));
    expect(zones.map((z) => z.name)).toEqual(['Good']);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('“Bad”');
    expect(problems[0]).toContain(why);
  });
  it('takes as many corners as the limit allows', () => expect(read(polygon('Round', circle(MAX_ZONE_POINTS))).problems).toEqual([]));
  it('gives every part its own name and counts pins', () => {
    const parts = { type: 'Feature', properties: { name: 'A' }, geometry: { type: 'MultiPolygon', coordinates: [[square], [square]] } };
    const pin = { type: 'Feature', properties: { name: 'Shop' }, geometry: { type: 'Point', coordinates: square[0] } };
    const { zones, problems } = read(polygon('A (2)', square), parts, pin);
    expect(zones.map((z) => z.name)).toEqual(['A (2)', 'A', 'A (3)']);
    expect(problems).toEqual(['1 pin or line was left out.']);
  });
  it('refuses a circle without a sensible radius', () => {
    const at = (radiusKm: unknown) => ({ type: 'Feature', properties: { name: 'C', radiusKm }, geometry: { type: 'Point', coordinates: [80.4, 16.3] } });
    expect(read(at(5000), at('3'), at(-1)).zones).toEqual([]);
  });
  it.each([['PK\u0003\u0004', 'KMZ'], ['hello', 'GeoJSON or KML'], ['{"type":', 'damaged'], ['{}', 'no area'], ['null', 'GeoJSON or KML']])(
    'refuses %j', (text, why) => expect(() => readZoneFile(text)).toThrow(why));
  it('refuses more than 50 areas', () => expect(() => read(...Array(51).fill(polygon('A', square)))).toThrow('51 areas'));
});

describe('KML', () => {
  /** Just enough of the browser's DOMParser, on a real XML parser. */
  class El {
    kids: (El | string)[] = [];
    constructor(readonly tag: string) {}
    get textContent(): string { return this.kids.map((k) => (typeof k === 'string' ? k : k.textContent)).join(''); }
    getElementsByTagNameNS(_: string, tag: string): El[] { return this.kids.flatMap((k) => (typeof k === 'string' ? [] : [...(k.tag === tag ? [k] : []), ...k.getElementsByTagNameNS(_, tag)])); }
    getElementsByTagName(tag: string) { return this.getElementsByTagNameNS('*', tag); }
  }
  beforeAll(() => vi.stubGlobal('DOMParser', class {
    parseFromString(text: string) {
      const stack = [new El('')];
      const top = () => stack[stack.length - 1]!;
      const parser = new SaxesParser({ xmlns: true });
      parser.on('error', () => top().kids.push(new El('parsererror')));
      parser.on('opentag', (t) => { const el = new El(t.local); top().kids.push(el); stack.push(el); });
      parser.on('closetag', () => { stack.pop(); });
      parser.on('text', (t) => { top().kids.push(t); });
      parser.on('cdata', (t) => { top().kids.push(t); });
      parser.write(text).close();
      return stack[0];
    }
  }));
  afterAll(() => vi.unstubAllGlobals());

  const kml = (inner: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>My map</name><Folder>${inner}</Folder></Document></kml>`;
  const ring = (points: Pt[]) => `<LinearRing><tessellate>1</tessellate><coordinates>\n${[...points, points[0]!].map((p) => `      ${p.join(',')},0`).join('\n')}\n</coordinates></LinearRing>`;
  const area = (name: string, extra = '') => `<Placemark><name>${name}</name><Polygon><outerBoundaryIs>${ring(square)}</outerBoundaryIs>${extra}</Polygon></Placemark>`;

  it('reads a Google My Maps export: names, areas, and no pins or holes', () => {
    const { zones, problems } = readZoneFile(kml(
      area('<![CDATA[Town & lake]]>') + area('Ring', `<innerBoundaryIs>${ring(square)}</innerBoundaryIs>`) + '<Placemark><name>Shop</name><Point><coordinates>80.4,16.3,0</coordinates></Point></Placemark>'));
    expect(zones).toEqual([{ name: 'Town & lake', type: 'POLYGON', polygon: square, centerLat: null, centerLng: null, radiusKm: null }]);
    expect(problems).toEqual(['“Ring” has a hole in it, which a delivery zone cannot have.', '1 pin or line was left out.']);
  });
  it('refuses broken files and document types', () => {
    expect(() => readZoneFile('<kml><Placemark></kml>')).toThrow('damaged');
    expect(() => readZoneFile('<!DOCTYPE kml [<!ENTITY a "b">]><kml/>')).toThrow('damaged');
  });
});
