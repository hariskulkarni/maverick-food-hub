/** The rider phone app has no test runner of its own, so its phone-free map logic is tested here. */
import { describe, expect, it } from 'vitest';
import {
  advance,
  distanceText,
  OFF_ROUTE_FIXES,
  roadOf,
  routeEta,
  spokenText,
  stepText,
  toTrack,
  whatToSay,
  type Said
} from '../../../rider-native/lib/guidance';
import { boundsOf, isNight, saveBounds, SAVE_ZOOMS, slimStyle, tileCount } from '../../../rider-native/lib/map-core';
import * as appRoute from '../../../rider-native/lib/route';
import * as webRoute from '@/lib/geo/route';

const HERE = { lat: 16.3, lng: 80.44 };
/** A point this many metres north and east of HERE. */
const at = (north: number, east: number) => ({
  lat: HERE.lat + north / 111_195,
  lng: HERE.lng + east / (111_195 * Math.cos((HERE.lat * Math.PI) / 180))
});

function encode(points: { lat: number; lng: number }[]): string {
  let out = '';
  let prev = [0, 0];
  for (const p of points) {
    const now = [Math.round(p.lat * 1e5), Math.round(p.lng * 1e5)];
    now.forEach((n, i) => {
      let v = (n - prev[i]) << 1;
      if (v < 0) v = ~v;
      for (; v >= 32; v >>= 5) out += String.fromCharCode(((v & 31) | 32) + 63);
      out += String.fromCharCode(v + 63);
    });
    prev = now;
  }
  return out;
}

const step = (kind: appRoute.RouteStep['kind'], text: string, index: number): appRoute.RouteStep => ({ kind, text, at: index, distanceM: 0 });

/** 600 m north, then 400 m east. */
const plan: appRoute.RoutePlan = {
  source: 'road',
  destination: at(600, 400),
  routes: [
    {
      distanceKm: 1,
      durationMin: 5,
      polyline: encode([at(0, 0), at(600, 0), at(600, 400)]),
      steps: [
        step('depart', 'Drive north on Station Road.', 0),
        step('right', 'Turn right onto Brodipet Main Road.', 1),
        step('arrive', 'You have arrived at your destination.', 2)
      ]
    }
  ]
};
const track = toTrack(plan)!;

describe('following the line', () => {
  it('decodes a line the same way as the web app', () => {
    const line = plan.routes[0].polyline!;
    expect(appRoute.decodePolyline(line)).toEqual(webRoute.decodePolyline(line));
  });

  it('has nothing to follow for an estimate', () => {
    expect(toTrack({ ...plan, source: 'estimate' })).toBeNull();
    expect(toTrack({ ...plan, routes: [{ distanceKm: 1, durationMin: 5, steps: [] }] })).toBeNull();
  });

  it('snaps to the line and counts down to the next turn', () => {
    const p = advance(null, track, at(400, 10));
    expect(p.offM).toBeCloseTo(10, 0);
    expect(p.step?.kind).toBe('right');
    expect(Math.abs(p.toStepM - 200)).toBeLessThan(3);
    expect(Math.abs(p.remainingM - 600)).toBeLessThan(3);
    expect(advance(p, track, at(600, 100)).step?.kind).toBe('arrive');
    expect(advance(p, track, at(600, 400)).step?.kind).toBe('arrive');
  });

  it('stays on the right pass of a road that is used twice', () => {
    const back = toTrack({ ...plan, routes: [{ ...plan.routes[0], polyline: encode([at(0, 0), at(1000, 0), at(0, 0)]) }] })!;
    let p = advance(null, back, at(900, 0));
    p = advance(p, back, at(1000, 0));
    p = advance(p, back, at(850, 0));
    expect(Math.abs(p.alongM - 1150)).toBeLessThan(5);
  });

  it('asks for a new route only after three good fixes in a row off the line', () => {
    const off = { ...at(300, -90), accuracy: 10 };
    let p = advance(null, track, { ...at(300, 0), accuracy: 10 });
    p = advance(p, track, off);
    p = advance(p, track, off);
    expect(p.offCount).toBe(2);
    p = advance(p, track, { ...at(300, -400), accuracy: 80 });
    expect(p.offCount).toBe(2);
    expect(advance(p, track, { ...at(310, 0), accuracy: 10 }).offCount).toBe(0);
    expect(advance(p, track, off).offCount).toBe(OFF_ROUTE_FIXES);
  });

  it('starts again on a new route', () => {
    const p = advance({ ...advance(null, track, at(300, -90)), offCount: 5 }, toTrack(plan)!, at(300, 0));
    expect(p.offCount).toBe(0);
  });
});

describe('distance and time left', () => {
  it('uses the road when there is one', () => {
    const eta = routeEta(plan, at(0, 0), advance(null, track, at(500, 0)), at(500, 0), null)!;
    expect(eta.estimate).toBe(false);
    expect(eta.km).toBeCloseTo(0.5, 1);
    expect(eta.min).toBe(3);
  });

  it('shrinks an estimate as the rider gets nearer, and says it is one', () => {
    const guess = { ...plan, source: 'estimate' as const, routes: [{ distanceKm: 1.3, durationMin: 6, steps: [] }], destination: at(1000, 0) };
    const eta = routeEta(guess, at(0, 0), null, at(500, 0), null)!;
    expect(eta).toMatchObject({ estimate: true, min: 3 });
    expect(eta.km).toBeCloseTo(0.65, 2);
  });

  it('guesses from the stop alone before the server answers', () => {
    expect(routeEta(null, null, null, at(0, 0), at(1000, 0))).toMatchObject({ estimate: true, min: 3 });
    expect(routeEta(null, null, null, at(0, 0), null)).toBeNull();
  });
});

describe('voice', () => {
  it('speaks at the start, at about 200 m and at about 40 m, once each', () => {
    const heard: string[] = [];
    let said: Said | null = null;
    let p = null as ReturnType<typeof advance> | null;
    for (let m = 0; m <= 600; m += 8) {
      p = advance(p, track, at(m, 0));
      const next = whatToSay(said, p);
      if (next && p.step?.kind === 'right') heard.push(`${next.stage} ${Math.round(p.toStepM / 10) * 10}`);
      said = next ?? said;
    }
    expect(heard).toEqual(['start 600', 'far 190', 'near 40']);
  });

  it('does not say the same turn twice when it starts just before the 200 m mark', () => {
    const p = advance(null, track, at(350, 0));
    const first = whatToSay(null, p)!;
    expect(first.stage).toBe('far');
    expect(whatToSay(first, advance(p, track, at(420, 0)))).toBeNull();
  });

  it('is silent off the route', () => {
    expect(whatToSay(null, advance(null, track, at(300, -90)))).toBeNull();
  });

  it('words a turn in English and Hindi', () => {
    const [, right, arrive] = plan.routes[0].steps;
    expect(spokenText(right, 203, 'far', 'en')).toBe('In 200 metres, turn right onto Brodipet Main Road.');
    expect(spokenText(right, 40, 'near', 'en')).toBe('Turn right onto Brodipet Main Road.');
    expect(spokenText(right, 203, 'far', 'hi')).toBe('200 मीटर बाद दाएँ मुड़ें, Brodipet Main Road');
    expect(spokenText(arrive, 203, 'far', 'en')).toBe('Your stop is in 200 metres');
    expect(spokenText(arrive, 1420, 'start', 'hi')).toBe('आपकी मंज़िल 1.4 किलोमीटर दूर है');
    expect(stepText(step('roundabout', 'Enter the roundabout and take the 2nd exit onto Ring Road.', 3), 'hi')).toBe('गोल चक्कर पर 2 नंबर के रास्ते से निकलें, Ring Road');
    expect(stepText(step('roundabout', 'Exit the roundabout onto Ring Road.', 4), 'hi')).toBe('गोल चक्कर से निकलें, Ring Road');
    expect(stepText(step('straight', 'Take the ferry.', 5), 'hi')).toBe('Take the ferry.');
    expect(roadOf(step('left', 'Turn left.', 0))).toBeNull();
    expect(roadOf(step('left', 'Turn left onto Amaravathi Road/SH288. Continue on SH288.', 0))).toBe('Amaravathi Road/SH288');
  });

  it('writes short distances', () => {
    expect([4, 43, 212, 980, 1420].map(distanceText)).toEqual(['10 m', '40 m', '200 m', '1.0 km', '1.4 km']);
  });
});

describe('map', () => {
  it('hides borders and 3D buildings, and can read a saved area', () => {
    const style = {
      sources: { openmaptiles: { type: 'vector', url: 'x' } },
      layers: [{ type: 'line', 'source-layer': 'boundary' }, { type: 'fill-extrusion', 'source-layer': 'building' }, { type: 'line', 'source-layer': 'transportation' }]
    };
    expect(slimStyle(style).layers).toEqual([style.layers[2]]);
    expect(slimStyle(style).sources).toBe(style.sources);
    expect(slimStyle(style, ['t']).sources.openmaptiles).toEqual({ type: 'vector', tiles: ['t'], minzoom: 0, maxzoom: 14 });
  });

  it('is dark at night in India', () => {
    expect(isNight(Date.parse('2026-12-31T12:00:00+05:30'))).toBe(false);
    expect(isNight(Date.parse('2026-12-31T18:29:00+05:30'))).toBe(false);
    expect(isNight(Date.parse('2026-12-31T18:31:00+05:30'))).toBe(true);
    expect(isNight(Date.parse('2026-12-31T05:59:00+05:30'))).toBe(true);
    expect(isNight(Date.parse('2026-12-31T06:01:00+05:30'))).toBe(false);
  });

  it('frames one point without zooming all the way in', () => {
    const [w, s, e, n] = boundsOf([HERE])!;
    expect(e - w).toBeCloseTo(0.015);
    expect(n - s).toBeCloseTo(0.015);
    expect(boundsOf([])).toBeNull();
  });

  it('keeps a saved area far below the 3,000 tiles the tile provider allows', () => {
    const [w, s, e, n] = saveBounds(HERE);
    expect(tileCount([w, s, e, n], 0, 0)).toBe(1);
    const count = tileCount([w, s, e, n], SAVE_ZOOMS.min, SAVE_ZOOMS.max);
    expect(count).toBeGreaterThan(81);
    expect(count).toBeLessThan(300);
  });
});
