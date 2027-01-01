/** Findings of the live check of 1 January 2027. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ restaurants: vi.fn(), brands: vi.fn() }));
vi.mock('next-auth', () => ({ default: () => ({ auth: vi.fn(async () => null) }) }));
vi.mock('@/server/auth.config', () => ({ authEdgeConfig: {} }));
vi.mock('@/server/db', () => ({ prisma: { restaurant: { findMany: h.restaurants }, brand: { findMany: h.brands } } }));
vi.mock('@/server/discovery-cms', () => ({
  getDiscoveryConfig: async () => ({ whatsOnYourMind: { tiles: [{ slug: 'biryani', enabled: true }, { slug: 'hidden', enabled: false }] } }),
}));

import { middleware } from '@/middleware';
import sitemap from '@/app/sitemap';
import { isOrdering } from '@/components/pwa/install-prompt';
import { PauseMotionButton, PlayVideoButton } from '@/components/playback-buttons';
import { startsByItself, type Playback } from '@/components/use-playback';
import { matchesSearch, searchWords } from '@/lib/search-words';

it('keeps the install bar away while the customer is ordering', () => {
  for (const path of ['/cart', '/checkout', '/checkout/payment-status', '/r/some-place', '/r/some-place/reviews']) expect(isOrdering(path, 0)).toBe(true);
  for (const path of ['/', '/restaurants', '/rider-app', '/refunds', '/careers']) expect(isOrdering(path, 0)).toBe(false);
  expect(isOrdering('/', 1)).toBe(true);
});

describe('www', () => {
  const visit = (url: string, host: string, method = 'GET') => middleware(new NextRequest(url, { method, headers: { host, 'x-forwarded-proto': 'https' } }));
  it('moves page visits to the main address with path and query', async () => {
    const res = await visit('http://127.0.0.1:3000/restaurants?q=a%26b&sort=name', 'www.flavrly.in');
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('https://flavrly.in/restaurants?q=a%26b&sort=name');
  });
  it('never leaves our address', async () => {
    const res = await visit('http://127.0.0.1:3000//example.com/x', 'www.flavrly.in');
    expect(new URL(res.headers.get('location')!).host).toBe('flavrly.in');
  });
  it.each([
    ['https://www.flavrly.in/restaurants', 'www.flavrly.in', 'POST'],
    ['https://www.flavrly.in/api/webhooks/razorpay', 'www.flavrly.in', 'GET'],
    ['https://www.flavrly.in/api/webhooks/razorpay', 'www.flavrly.in', 'POST'],
    ['https://flavrly.in/restaurants', 'flavrly.in', 'GET'],
    ['https://portal.flavrly.in/login', 'portal.flavrly.in', 'GET'],
    ['http://localhost:3000/restaurants', 'localhost:3000', 'GET'],
  ])('leaves %s alone (%s %s)', async (url, host, method) => {
    expect((await visit(url, host, method)).status).not.toBe(301);
  });
});

describe('videos on phones', () => {
  it('starts only a file that is known to be small', () => {
    expect(startsByItself(true, 4_400_000)).toBe(true);
    for (const bytes of [48_184_097, 0, null, Number.NaN]) expect(startsByItself(true, bytes)).toBe(false);
    expect(startsByItself(false, null)).toBe(true);
  });
  it('names its buttons', () => {
    const playback = { choice: null, choose: () => {} } as unknown as Playback;
    expect(renderToStaticMarkup(createElement(PlayVideoButton, { playback }))).toContain('aria-label="Play video"');
    expect(renderToStaticMarkup(createElement(PauseMotionButton, { playback }))).toContain('aria-label="Pause banner"');
    expect(renderToStaticMarkup(createElement(PauseMotionButton, { playback: { ...playback, choice: 'pause' } }))).toContain('aria-label="Play banner"');
  });
});

it('finds dishes by their Telugu name and by other spellings', () => {
  const finds = (query: string, dish: string) => matchesSearch(dish, searchWords(query));
  for (const q of ['బిర్యానీ', 'biriyani', 'Biryani', 'చికెన్ బిర్యానీ', 'biryani chicken']) expect(finds(q, 'Chicken Dum Biryani')).toBe(true);
  expect(finds('biryani', 'చికెన్ బిర్యానీ')).toBe(true);
  expect(finds('పెరుగు అన్నం', 'Curd Rice')).toBe(true);
  expect(finds('మటన్ బిర్యానీ', 'Chicken Dum Biryani')).toBe(false);
  expect(finds('paradise', 'Chicken Dum Biryani')).toBe(false);
  expect(finds('  ', 'Chicken Dum Biryani')).toBe(true);
});

describe('sitemap', () => {
  beforeEach(() => {
    h.restaurants.mockResolvedValue([{ slug: 'place', updatedAt: new Date() }]);
    h.brands.mockResolvedValue([{ slug: 'group', updatedAt: new Date() }]);
  });
  it('lists category, brand, dine-in and sign-up pages, and no hidden category', async () => {
    const urls = (await sitemap()).map((e) => e.url.replace('https://flavrly.in', ''));
    expect(urls).toEqual(expect.arrayContaining(['/r/place', '/category/biryani', '/brand/group', '/dine-in', '/signup/restaurant', '/signup/rider']));
    expect(urls).not.toContain('/category/hidden');
  });
});
