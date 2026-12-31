/** Pasted text to a place: short links, the order of the address searches, and honest answers. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ photon: vi.fn(), nominatim: vi.fn() }));
vi.mock('@/server/geo/autocomplete', () => ({ autocomplete: (...a: unknown[]) => h.photon(...a) }));
vi.mock('@/server/geocoding', () => ({ searchAddresses: (...a: unknown[]) => h.nominatim(...a) }));

import { addressAttempts, clearLocationCache, expandShortLink, resolveLocation } from '@/server/geo/resolve-location';

const f = vi.fn();
const redirect = (location: string | null, status = 302) => new Response(null, { status, headers: location ? { location } : {} });
const SHORT = 'https://maps.app.goo.gl/AbC1';
const FULL = 'https://www.google.com/maps/place/Cubbon+Park/data=!3d12.9352!4d77.6245';

beforeEach(() => {
  clearLocationCache();
  f.mockReset();
  vi.stubGlobal('fetch', f);
  h.photon.mockReset().mockResolvedValue([]);
  h.nominatim.mockReset().mockResolvedValue([]);
});
afterEach(() => vi.unstubAllGlobals());

describe('expandShortLink', () => {
  it('follows short links and never opens the full one', async () => {
    f.mockResolvedValueOnce(redirect('https://goo.gl/maps/x')).mockResolvedValueOnce(redirect(FULL));
    expect(await expandShortLink(SHORT)).toEqual({ url: FULL });
    expect(f.mock.calls.map((c) => c[0])).toEqual([SHORT, 'https://goo.gl/maps/x']);
    expect(f.mock.calls[0][1]).toMatchObject({ redirect: 'manual', signal: expect.any(AbortSignal) });
  });
  it.each([
    ['another site', 'https://example.com/maps/@12.9,77.6'],
    ['a look-alike host', 'https://www.google.com.example.com/maps/@12.9,77.6'],
    ['plain http', 'http://maps.app.goo.gl/x'],
    ['a private address', 'https://192.168.0.1/maps'],
    ['the metadata address', 'http://169.254.169.254/latest/meta-data'],
    ['localhost', 'https://localhost/maps'],
    ['a port', 'https://maps.app.goo.gl:8443/x'],
    ['a login in the link', 'https://a:b@maps.app.goo.gl/x'],
    ['Google outside Maps', 'https://www.google.com/search?q=x'],
    ['a file', 'file:///etc/hosts'],
    ['nowhere', null],
  ])('refuses a redirect to %s', async (_n, to) => {
    f.mockResolvedValue(redirect(to));
    expect(await expandShortLink(SHORT)).toBe('refused');
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('stops after three hops', async () => {
    f.mockImplementation(async () => redirect(SHORT));
    expect(await expandShortLink(SHORT)).toBe('refused');
    expect(f).toHaveBeenCalledTimes(3);
  });
  it('never contacts a host that is not on the list', async () => {
    for (const u of ['https://10.0.0.1/x', 'https://bit.ly/x', 'http://goo.gl/maps/x', 'nonsense']) expect(await expandShortLink(u)).toBe('refused');
    expect(f).not.toHaveBeenCalled();
  });
  it('a timeout or a server error is "unavailable"', async () => {
    f.mockRejectedValueOnce(new DOMException('slow', 'TimeoutError'));
    expect(await expandShortLink(SHORT)).toBe('unavailable');
    f.mockResolvedValueOnce(redirect(null, 503));
    expect(await expandShortLink(SHORT)).toBe('unavailable');
  });
});

describe('addressAttempts', () => {
  it('drops the door, floor and landmark, then keeps area, town and PIN, then the PIN', () => {
    expect(addressAttempts('Flat 4B, 2nd Floor, Rose Residency, 80 Feet Road near City Bank, Koramangala, Bengaluru, Karnataka - 560034')).toEqual([
      'Flat 4B, 2nd Floor, Rose Residency, 80 Feet Road near City Bank, Koramangala, Bengaluru, Karnataka - 560034',
      'Rose Residency, 80 Feet Road, Koramangala, Bengaluru, Karnataka, 560034',
      'Koramangala, Bengaluru, 560034',
      '560034',
    ]);
    expect(addressAttempts('Charminar')).toEqual(['Charminar']);
    expect(addressAttempts('560034')).toEqual(['560034']);
    expect(addressAttempts('12-3-45/A, 7th Main Road, Guntur')).toEqual(['12-3-45/A, 7th Main Road, Guntur', '7th Main Road, Guntur']);
  });
});

describe('resolveLocation', () => {
  const place = (label: string, pincode?: string) => ({ lat: 12.93, lng: 77.62, label, ...(pincode ? { pincode } : {}) });

  it('needs no outside service for coordinates', async () => {
    expect(await resolveLocation('77.6245, 12.9352')).toMatchObject({ status: 'found', places: [{ lat: 12.9352, lng: 77.6245 }], message: expect.stringMatching(/swapped/) });
    expect(await resolveLocation('51.5007, -0.1246')).toMatchObject({ status: 'found', message: expect.stringMatching(/outside India/) });
    expect(h.photon).not.toHaveBeenCalled();
    expect(f).not.toHaveBeenCalled();
  });
  it('opens a short link', async () => {
    f.mockResolvedValue(redirect(FULL));
    expect(await resolveLocation(`Come here ${SHORT}`)).toEqual({
      status: 'found', places: [{ lat: 12.9352, lng: 77.6245, label: 'Cubbon Park' }], approximate: false, message: null,
    });
    f.mockRejectedValue(new Error('down'));
    expect((await resolveLocation(SHORT)).status).toBe('unavailable');
  });
  it('is exact when the first search has every word, under the old city name too', async () => {
    h.photon.mockResolvedValue([place('Charminar, Hyderabad, Telangana, India')]);
    expect(await resolveLocation('Charminar, Hyderabad')).toMatchObject({ status: 'found', approximate: false, message: null });
    h.photon.mockResolvedValue([place('MG Road, Bengaluru, India')]);
    expect(await resolveLocation('MG Road Bangalore')).toMatchObject({ approximate: false });
  });
  it('tries each service with the whole text, then simpler text, and says the match is approximate', async () => {
    const seen: string[] = [];
    h.photon.mockImplementation(async (q: string) => { seen.push(`photon ${q}`); return []; });
    h.nominatim.mockImplementation(async (q: string) => { seen.push(`nominatim ${q}`); return q === 'Koramangala, Bengaluru, 560034' ? [place('Koramangala, Bengaluru, Karnataka, 560034, India', '560034')] : []; });
    const r = await resolveLocation('Phone 98765 43210, Flat 4B, Rose Residency, Koramangala, Bengaluru, 560034');
    expect(seen).toEqual([
      'photon Flat 4B, Rose Residency, Koramangala, Bengaluru, 560034', 'nominatim Flat 4B, Rose Residency, Koramangala, Bengaluru, 560034',
      'photon Rose Residency, Koramangala, Bengaluru, 560034', 'nominatim Rose Residency, Koramangala, Bengaluru, 560034',
      'photon Koramangala, Bengaluru, 560034', 'nominatim Koramangala, Bengaluru, 560034',
    ]);
    expect(r).toMatchObject({ status: 'found', approximate: true, message: expect.stringMatching(/not the exact spot/) });
  });
  it('drops a match whose PIN is in another region and keeps a weak one only as a guess', async () => {
    h.photon.mockResolvedValue([place('Gandhi Nagar, Jammu, India', '180004')]);
    expect((await resolveLocation('Gandhi Nagar, Bengaluru 560009')).status).toBe('not_found');
    h.photon.mockResolvedValue([place('Charminar, Hyderabad, India')]);
    expect(await resolveLocation('Charminr')).toMatchObject({ status: 'found', approximate: true });
  });
  it('tells "not found" from "not working"', async () => {
    expect((await resolveLocation('Nowhere Street')).status).toBe('not_found');
    clearLocationCache();
    h.photon.mockRejectedValue(new Error('down'));
    expect((await resolveLocation('Nowhere Street')).status).toBe('unavailable');
    h.nominatim.mockResolvedValue([place('Nowhere Street, Guntur')]);
    clearLocationCache();
    expect((await resolveLocation('Nowhere Street')).status).toBe('found');
  });
  it('remembers an answer, but not a failure', async () => {
    h.photon.mockResolvedValue([place('Charminar, Hyderabad')]);
    await resolveLocation('Charminar');
    await resolveLocation('charminar');
    expect(h.photon).toHaveBeenCalledTimes(1);
  });
  it('finds a short plus code from its town, or from where the map is', async () => {
    h.photon.mockResolvedValue([{ lat: 12.97, lng: 77.59, label: 'Bengaluru, Karnataka' }]);
    const r = await resolveLocation('XHPF+3R Bengaluru');
    expect(r).toMatchObject({ status: 'found', approximate: false });
    expect((await resolveLocation('XHPF+3R', { lat: 12.97, lng: 77.59 })).places[0]).toMatchObject({ lat: r.places[0]!.lat, lng: r.places[0]!.lng });
    expect(await resolveLocation('XHPF+3R')).toMatchObject({ status: 'not_found', message: expect.stringMatching(/town/) });
  });
  it('falls back to the middle of the map in a link with only a name', async () => {
    expect(await resolveLocation('https://www.google.com/maps/place/Unknown+Cafe/@12.97,77.59,15z')).toMatchObject({
      status: 'found', approximate: true, places: [{ lat: 12.97, lng: 77.59, label: 'Unknown Cafe' }],
    });
  });
  it('refuses very long address text', async () => {
    expect(await resolveLocation('Road, '.repeat(200))).toMatchObject({ status: 'not_found', message: expect.stringMatching(/too long/) });
    expect(h.photon).not.toHaveBeenCalled();
  });
});
