/** The best few riders are compared by road time; without an answer the order stays as it was. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const matrix = vi.hoisted(() => vi.fn());
vi.mock('@/server/geo/engine', async (real) => ({ ...(await real<object>()), engineMatrix: matrix }));
vi.mock('@/server/db', () => ({ prisma: {} }));
import { byRoadTime, type RiderScore } from '@/server/rider-allocator';

const branch = { lat: 16.3, lng: 80.44 };
const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
const at = new Map<string, { lat: number | null; lng: number | null }>(ids.map((id, i) => [id, { lat: 16.3, lng: 80.44 + (i + 1) / 1000 }]));
const ranked = ids.map((riderId, i) => ({ riderId, riderName: riderId, distanceKm: 0, currentLoad: 0, rating: 5, score: (i + 1) * 0.107, maxOrders: 2 })) satisfies RiderScore[];
const order = (list: RiderScore[]) => list.map((r) => r.riderId).join('');

beforeEach(() => { matrix.mockReset(); vi.stubEnv('VALHALLA_URL', 'http://127.0.0.1:8002'); });
afterEach(() => vi.unstubAllEnvs());

describe('byRoadTime', () => {
  it('asks once about five riders and puts the quickest first', async () => {
    // "a" is nearest in a straight line, but across the railway.
    matrix.mockResolvedValue({ min: [[20], [3], [2], [4], [5]], km: [] });
    expect(order(await byRoadTime(ranked, at, branch))).toBe('cbdeafg');
    expect(matrix).toHaveBeenCalledTimes(1);
    expect(matrix.mock.calls[0]![0]).toHaveLength(5);
  });
  it('keeps the order when the engine fails or is not there', async () => {
    matrix.mockRejectedValue(new Error('slow'));
    expect(await byRoadTime(ranked, at, branch)).toBe(ranked);
    vi.stubEnv('VALHALLA_URL', '');
    expect(await byRoadTime(ranked, at, branch)).toBe(ranked);
    expect(matrix).toHaveBeenCalledTimes(1);
  });
  it('leaves a rider without a position in their place', async () => {
    matrix.mockResolvedValue({ min: [[20], [3], [2], [4], [5]], km: [] });
    expect(order(await byRoadTime(ranked, new Map(at).set('a', { lat: null, lng: null }), branch))).toBe('adcefbg');
  });
});
