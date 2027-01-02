/** The two address search services: what is sent, what comes back, and a dead one never blocks the rest. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const photon = {
  features: [
    {
      geometry: { type: 'Point', coordinates: [80.4365, 16.3067] },
      properties: { name: 'Brodipet', street: '2nd Lane', city: 'Guntur', state: 'Andhra Pradesh', postcode: '522002', country: 'India', countrycode: 'IN' }
    },
    { geometry: { type: 'Point', coordinates: [77.59, 12.97] }, properties: { name: 'MG Road', city: 'Bengaluru', country: 'India' } },
    { geometry: { type: 'Point', coordinates: [85.32, 27.71] }, properties: { name: 'Thamel', country: 'Nepal', countrycode: 'NP' } }
  ]
};
const ok = (body: unknown) => ({ ok: true, json: async () => body });
const f = vi.fn();

let autocomplete: typeof import('@/server/geo/autocomplete').autocomplete;
let geo: typeof import('@/server/geocoding');

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  f.mockReset();
  vi.stubGlobal('fetch', f);
  ({ autocomplete } = await import('@/server/geo/autocomplete'));
  geo = await import('@/server/geocoding');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('our own Photon', () => {
  const own = () => f.mockImplementation(async () => new Response(JSON.stringify(photon)));
  it('answers while somebody types, without the queue', async () => {
    vi.stubEnv('PHOTON_URL', 'http://127.0.0.1:2322/');
    own();
    const { suggest } = await import('@/server/geo/autocomplete');
    expect((await Promise.all([suggest('br'), suggest('bro'), autocomplete('brod')])).map((p) => p.length)).toEqual([2, 2, 2]);
    expect(f.mock.calls.every(([url]) => url.startsWith('http://127.0.0.1:2322/api?'))).toBe(true);
  });
  it('names landmarks near a pin', async () => {
    vi.stubEnv('PHOTON_URL', 'http://127.0.0.1:2322');
    own();
    const { nearbyLandmarks } = await import('@/server/geo/autocomplete');
    expect((await nearbyLandmarks({ lat: 16.3, lng: 80.4 }))[0]!.label).toMatch(/^Brodipet/);
    expect(f.mock.calls[0]![0]).toContain('/reverse?lat=16.3&lon=80.4&radius=0.3');
  });
  it('is never the public server', async () => {
    const { ownPhotonUrl, suggest } = await import('@/server/geo/autocomplete');
    for (const url of ['', 'https://photon.komoot.io', 'https://PHOTON.komoot.io/', 'http://photon.komoot.io:80']) {
      vi.stubEnv('PHOTON_URL', url);
      expect(ownPhotonUrl(), url).toBeNull();
      await expect(suggest('brod')).rejects.toThrow();
    }
    expect(f).not.toHaveBeenCalled();
  });
});

it('NOMINATIM_URL moves both Nominatim calls', async () => {
  vi.stubEnv('NOMINATIM_URL', 'http://127.0.0.1:8080/');
  f.mockResolvedValue(ok([]));
  await geo.searchAddresses('a');
  const reverse = geo.reverseGeocode(16, 80);
  await vi.advanceTimersByTimeAsync(1500);
  await reverse;
  expect(f.mock.calls.map(([url]) => url.split('?')[0])).toEqual(['http://127.0.0.1:8080/search', 'http://127.0.0.1:8080/reverse']);
});

describe('autocomplete (Photon)', () => {
  it('reads places inside India and names the site, not a person', async () => {
    f.mockResolvedValue(ok(photon));
    expect(await autocomplete('brod')).toEqual([
      { label: 'Brodipet, 2nd Lane, Guntur, Andhra Pradesh, India', lat: 16.3067, lng: 80.4365, pincode: '522002' },
      { label: 'MG Road, Bengaluru, India', lat: 12.97, lng: 77.59 }
    ]);
    const [url, init] = f.mock.calls[0] as [string, { headers: Record<string, string>; signal: AbortSignal }];
    expect(Object.fromEntries(new URL(url).searchParams)).toMatchObject({ q: 'brod', lat: '16.3067', lon: '80.4365' });
    expect(init.headers['User-Agent']).toMatch(/^\S+\/1\.0 \(\+https?:\/\/[^@]+\)$/);
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('looks near a given point', async () => {
    f.mockResolvedValue(ok({ features: [] }));
    await autocomplete('x', { lat: 1.5, lng: 2.5 });
    expect(Object.fromEntries(new URL(f.mock.calls[0][0]).searchParams)).toMatchObject({ lat: '1.5', lon: '2.5' });
  });

  it('says when the service fails instead of "nothing found"', async () => {
    f.mockResolvedValue({ ok: false, status: 503 });
    await expect(autocomplete('abc')).rejects.toThrow('503');
  });
});

describe('the queue', () => {
  it('keeps one call a second for each service and carries on after a failure', async () => {
    const at: [string, number][] = [];
    const start = Date.now();
    f.mockImplementation(async (url: string) => {
      at.push([new URL(url).host.split('.')[0]!, Date.now() - start]);
      if (at.length === 1) throw new DOMException('slow', 'TimeoutError');
      return ok([]);
    });
    const all = Promise.allSettled([geo.searchAddresses('a'), geo.searchAddresses('b'), autocomplete('c')]);
    await vi.advanceTimersByTimeAsync(1500);
    expect((await all).map((r) => r.status)).toEqual(['rejected', 'fulfilled', 'fulfilled']);
    expect(at).toEqual([['nominatim', 0], ['photon', 0], ['nominatim', 1000]]);
  });

  it('refuses more work when too many searches wait', async () => {
    f.mockResolvedValue(ok([]));
    const all = Promise.allSettled(Array.from({ length: 9 }, (_, i) => geo.searchAddresses(String(i))));
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await all).map((r) => r.status)).toEqual([...Array(8).fill('fulfilled'), 'rejected']);
  });

  it('a reverse lookup that fails leaves the fields empty', async () => {
    f.mockRejectedValue(new Error('down'));
    expect(await geo.reverseGeocode(12.9, 77.6)).toEqual({ line1: '', city: '', state: '', postalCode: '', country: 'IN' });
  });
});
