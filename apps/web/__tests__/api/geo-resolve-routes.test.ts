/** Who may search for a place, how often, and what they may send. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ web: null as any, rider: null as any, resolve: vi.fn(async (..._a: unknown[]) => ({ status: 'not_found' })), reverse: vi.fn() }));
vi.mock('@/server/auth', () => ({ auth: async () => h.web }));
vi.mock('@/server/rider-auth', () => ({ auth: async () => h.rider, riderForbidden: async () => new Response('Forbidden', { status: 403 }) }));
vi.mock('@/server/geo/resolve-location', () => ({ resolveLocation: h.resolve }));
vi.mock('@/server/geocoding', () => ({ reverseGeocode: h.reverse }));

import { POST as web } from '@/app/api/geo/resolve/route';
import { POST as rider } from '@/app/api/rider/places/resolve/route';
import { POST as address } from '@/app/api/rider/places/address/route';

const req = (body: unknown, ip: string) =>
  new Request('http://x/api', { method: 'POST', headers: { 'x-real-ip': ip }, body: JSON.stringify(body) });
const until429 = async (post: typeof web, ip: (i: number) => string) => {
  for (let i = 0; i < 200; i++) if ((await post(req({ text: 'x' }, ip(i)))).status === 429) return i;
  return -1;
};

beforeEach(() => { h.web = h.rider = null; h.resolve.mockClear(); });

describe('/api/geo/resolve', () => {
  it('answers guests, with a lower limit for each address', async () => {
    expect(await until429(web, () => '203.0.113.1')).toBe(20);
    expect((await web(req({ text: 'x' }, '203.0.113.2'))).status).toBe(200);
  });
  it('limits a signed-in person across addresses', async () => {
    h.web = { user: { id: 'u1', role: 'ADMIN' } };
    expect(await until429(web, (i) => `203.0.113.${10 + i}`)).toBe(30);
  });
  it('checks what is sent', async () => {
    for (const body of [null, {}, { text: '  ' }, { text: 'x'.repeat(2001) }])
      expect((await web(req(body, '203.0.113.90'))).status).toBe(400);
    expect(h.resolve).not.toHaveBeenCalled();
    await web(req({ text: ' x ', near: { lat: 12, lng: 77 } }, '203.0.113.90'));
    expect(h.resolve).toHaveBeenLastCalledWith('x', { lat: 12, lng: 77 });
    await web(req({ text: 'x', near: { lat: 91, lng: 0 } }, '203.0.113.90'));
    expect(h.resolve).toHaveBeenLastCalledWith('x', undefined);
  });
});

describe('/api/rider/places/resolve', () => {
  it('is for signed-in riders only', async () => {
    expect((await rider(req({ text: 'x' }, '203.0.113.91'))).status).toBe(403);
    h.rider = { user: { id: 'c1', role: 'CUSTOMER' } };
    expect((await rider(req({ text: 'x' }, '203.0.113.91'))).status).toBe(403);
    expect(h.resolve).not.toHaveBeenCalled();
    h.rider = { user: { id: 'r1', role: 'RIDER' } };
    expect((await rider(req({ text: 'x' }, '203.0.113.91'))).status).toBe(200);
  });
});

describe('/api/rider/places/address', () => {
  const point = { lat: 16.3, lng: 80.44 };
  it('is for signed-in riders and places in India', async () => {
    for (const role of [null, 'CUSTOMER', 'ADMIN']) {
      h.rider = role && { user: { id: 'x', role } };
      expect((await address(req(point, '203.0.113.92'))).status).toBe(403);
    }
    h.rider = { user: { id: 'r2', role: 'RIDER' } };
    for (const bad of [null, {}, { lat: 51.5, lng: -0.1 }]) expect((await address(req(bad, '203.0.113.92'))).status).toBe(400);
    expect(h.reverse).not.toHaveBeenCalled();
  });
  it('gives one line, or null when the map knows nothing', async () => {
    h.rider = { user: { id: 'r3', role: 'RIDER' } };
    h.reverse.mockResolvedValueOnce({ line1: 'Brodipet Main Road', city: 'Guntur', state: 'Andhra Pradesh', postalCode: '522002', country: 'IN' });
    expect(await (await address(req(point, '203.0.113.93'))).json()).toEqual({ label: 'Brodipet Main Road, Guntur, 522002' });
    h.reverse.mockResolvedValueOnce({ line1: '', city: '', state: '', postalCode: '', country: 'IN' });
    expect(await (await address(req(point, '203.0.113.93'))).json()).toEqual({ label: null });
  });
});
