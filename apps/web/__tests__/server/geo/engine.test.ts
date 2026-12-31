/**
 * The road engine client, against answers recorded from the public Valhalla demo server (3.x) between public places in
 * Guntur, and what happens when the engine is slow, down or answers nonsense.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import answers from './valhalla-answers.json';
import { decodePolyline } from '@/lib/geo/route';
import { haversineKm } from '@/lib/utils';

const A = { lat: 16.3008, lng: 80.4428 };
const B = { lat: 16.313, lng: 80.429 };
const C = { lat: 16.3067, lng: 80.4365 };
const f = vi.fn();
const answer = (body: unknown, status = 200) => f.mockImplementation(async () => new Response(JSON.stringify(body), { status }));
const sent = (i = 0) => ({ url: f.mock.calls[i]![0] as string, body: JSON.parse(f.mock.calls[i]![1].body) });

let engine: typeof import('@/server/geo/engine');
let plan: typeof import('@/server/geo/plan');

beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal('fetch', f.mockReset());
  vi.stubEnv('VALHALLA_URL', 'http://127.0.0.1:8002/');
  engine = await import('@/server/geo/engine');
  plan = await import('@/server/geo/plan');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('reading routes', () => {
  it('turns 6-decimal lines into ours and joins the legs', async () => {
    answer(answers.route);
    const [r] = await engine.engineRoutes([A, B, C]);
    expect(sent()).toMatchObject({ url: 'http://127.0.0.1:8002/route', body: { costing: 'motor_scooter', units: 'kilometers', locations: [{ lat: A.lat, lon: A.lng }, {}, {}] } });
    expect(r!.distanceKm).toBeCloseTo(5.319, 2);
    expect(r!.durationMin).toBeCloseTo((858.095 + 239.132) / 60 * 1.5, 1);
    expect(r!.legs).toHaveLength(2);
    const line = decodePolyline(r!.polyline);
    expect(haversineKm(line[0]!, A)).toBeLessThan(0.2);
    expect(haversineKm(line[line.length - 1]!, C)).toBeLessThan(0.1);
    const ridden = line.slice(1).reduce((sum, p, i) => sum + haversineKm(line[i]!, p), 0);
    expect(ridden).toBeCloseTo(r!.distanceKm, 1);
  });

  it('names each turn and says where on the line it is', async () => {
    answer(answers.route);
    const [r] = await engine.engineRoutes([A, B, C]);
    const line = decodePolyline(r!.polyline);
    expect(r!.steps.slice(0, 5).map((s) => s.kind)).toEqual(['depart', 'left', 'left', 'right', 'left']);
    expect(r!.steps[1]).toMatchObject({ text: 'Turn left onto Station Road.', distanceM: 67, at: 2 });
    expect(r!.steps.map((s) => s.kind)).toEqual(expect.arrayContaining(['roundabout', 'slight-left', 'arrive']));
    expect(r!.steps.filter((s) => s.kind === 'arrive')).toHaveLength(2);
    // The steps of the second leg count on from the first one, up to the last point.
    r!.steps.slice(1).forEach((s, i) => expect(s.at).toBeGreaterThanOrEqual(r!.steps[i]!.at));
    expect(r!.steps[r!.steps.length - 1]!.at).toBe(line.length - 1);
  });

  it('reads the optimised order, a matched trail, the matrix and the area', async () => {
    answer(answers.optimized);
    expect((await engine.engineOptimized([A, B, C, A])).order).toEqual([0, 2, 1, 3]);
    answer(answers.trace);
    expect((await engine.engineMatch([A, C])).distanceKm).toBeCloseTo(0.8, 1);
    answer(answers.matrix);
    expect(await engine.engineMatrix([A, B], [C])).toEqual({ min: [[(624 / 60) * 1.5], [(239 / 60) * 1.5]], km: [[2.586], [1.375]] });
    answer(answers.isochrone);
    const area = await engine.engineReach(C, 10);
    expect(sent(3).body.contours).toEqual([{ time: 10 / 1.5 }]);
    expect(area.type).toBe('Polygon');
    expect(area.coordinates[0]!.length).toBeGreaterThan(20);
  });

  it('encodes what the shared decoder reads', () => {
    expect(engine.encodePolyline([{ lat: 38.5, lng: -120.2 }, { lat: 40.7, lng: -120.95 }, { lat: 43.252, lng: -126.453 }])).toBe('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
  });
});

describe('when the engine cannot help', () => {
  const estimate = { source: 'estimate', routes: [{ steps: [] }], destination: B };

  it('gives an estimate, with no line, when it is not set up', async () => {
    vi.stubEnv('VALHALLA_URL', '');
    const p = await plan.planRoute([A, B]);
    expect(p).toMatchObject(estimate);
    expect(p.routes[0]).not.toHaveProperty('polyline');
    expect(f).not.toHaveBeenCalled();
  });

  it('gives an estimate after a time-out, and does not make the next person wait', async () => {
    f.mockRejectedValue(new DOMException('slow', 'TimeoutError'));
    expect(await plan.planRoute([A, B])).toMatchObject(estimate);
    expect(f.mock.calls[0]![1].signal).toBeInstanceOf(AbortSignal);
    expect(await plan.planRoute([A, B])).toMatchObject(estimate);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('keeps asking after "no road here", which is about the place', async () => {
    answer({ error_code: 171, error: 'No suitable edges near location' }, 400);
    await plan.planRoute([A, B]);
    await plan.planRoute([A, B]);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('does not trust the answer', async () => {
    const leg = answers.route.trip.legs[0]!;
    for (const body of [
      [], {}, { trip: null }, { trip: { legs: [] } },
      { trip: { units: 'miles', legs: [leg] } },
      { trip: { legs: [{ ...leg, shape: 'zzzz~~~~' }] } },
      { trip: { legs: [{ ...leg, summary: { length: -1, time: 1 } }] } },
      { trip: { legs: [{ ...leg, summary: { length: '3', time: 1 } }] } }
    ]) {
      vi.resetModules();
      const fresh = await import('@/server/geo/plan');
      answer(body);
      expect(await fresh.planRoute([A, B]), JSON.stringify(body).slice(0, 60)).toMatchObject(estimate);
    }
    answer({ sources_to_targets: { durations: [[null]], distances: [[null]] } });
    await expect(engine.engineMatrix([A], [B])).rejects.toThrow();
    answer({ sources_to_targets: { durations: [[1]], distances: [[1]] } });
    await expect(engine.engineMatrix([A, B], [C])).rejects.toThrow();
  });

  it('stops reading an answer that is too large', async () => {
    f.mockImplementation(async () => new Response('x'.repeat(5_000_001)));
    await expect(engine.engineRoutes([A, B])).rejects.toThrow('too large');
  });

  it('does not ask about a journey no rider makes', async () => {
    expect(await plan.planRoute([A, { lat: 28.6, lng: 77.2 }])).toMatchObject({ source: 'estimate' });
    expect(f).not.toHaveBeenCalled();
  });
});

describe('stop order', () => {
  const job = (id: string, pickup: typeof A | null, drop: typeof A) => ({
    assignmentId: id, orderNumber: `ORD-${id}`, pickup: pickup && { ...pickup, label: 'Kitchen' }, drop: { ...drop, label: 'Door' }
  });

  it('never drops before its own pickup, even when the door is on the way', async () => {
    vi.stubEnv('VALHALLA_URL', '');
    const from = { lat: 16.3, lng: 80.4 };
    const kitchen = { lat: 16.3, lng: 80.44 };
    const near = { lat: 16.3, lng: 80.41 };
    const p = await plan.planStops(from, [job('1', kitchen, near), job('2', null, { lat: 16.3, lng: 80.42 })]);
    expect(p.stops.map((s) => `${s.type}${s.assignmentId}`)).toEqual(['drop2', 'pickup1', 'drop1']);
    expect(p).toMatchObject({ source: 'estimate' });
    expect(p).not.toHaveProperty('polyline');
    expect(p.stops.map((s) => s.etaMin)).toEqual([...p.stops.map((s) => s.etaMin)].sort((a, b) => a - b));
  });

  it('is the cheapest of every allowed order', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const after = [null, 0, null, 2, null, 4];
    for (let run = 0; run < 20; run++) {
      const min = Array.from({ length: 7 }, () => Array.from({ length: 7 }, () => 1 + rnd() * 30));
      const cost = (o: number[]) => o.reduce((sum, i, k) => sum + min[k ? o[k - 1]! + 1 : 0]![i + 1]!, 0);
      const all = (left: number[], done: number[]): number[][] =>
        left.length ? left.flatMap((i) => (after[i] === null || done.includes(after[i]!) ? all(left.filter((x) => x !== i), [...done, i]) : [])) : [done];
      const best = Math.min(...all([0, 1, 2, 3, 4, 5], []).map(cost));
      expect(cost(plan.bestOrder(min, after))).toBeCloseTo(best);
    }
  });

  it('copes with more orders than any rider has', () => {
    const n = 24;
    const min = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => Math.abs(i - j)));
    const after = Array.from({ length: n }, (_, i) => (i % 2 ? i - 1 : null));
    const order = plan.bestOrder(min, after);
    expect(new Set(order).size).toBe(n);
    after.forEach((first, i) => first !== null && expect(order.indexOf(first)).toBeLessThan(order.indexOf(i)));
  });

  it('has nothing to do without orders', async () => {
    expect(await plan.planStops(A, [])).toEqual({ source: 'estimate', stops: [], totalKm: 0, totalMin: 0 });
  });
});
