/** Who may search for a place, how often, and what they may send. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ web: null as any, rider: null as any, resolve: vi.fn(async (..._a: unknown[]) => ({ status: 'not_found' })) }));
vi.mock('@/server/auth', () => ({ auth: async () => h.web }));
vi.mock('@/server/rider-auth', () => ({ auth: async () => h.rider }));
vi.mock('@/server/geo/resolve-location', () => ({ resolveLocation: h.resolve }));

import { POST as web } from '@/app/api/geo/resolve/route';
import { POST as rider } from '@/app/api/rider/places/resolve/route';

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
