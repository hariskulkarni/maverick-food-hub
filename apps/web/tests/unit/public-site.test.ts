import { copyFile, mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';

const queryRaw = vi.hoisted(() => vi.fn());
vi.mock('@/server/db', () => ({ prisma: { $queryRaw: queryRaw } }));

import { cleanRow, cleanText } from '@/lib/clean-text';
import imageLoader, { imageSrcSet } from '@/lib/image-loader';
import { legalLines } from '@/lib/legal';
import { publicFssai } from '@/lib/public-fssai';
import { loadRatings } from '@/server/reviews/ratings';
import { GET as resize } from '@/app/img/[w]/[...path]/route';
import { GET as securityTxt } from '@/app/.well-known/security.txt/route';

const SRC = path.resolve(__dirname, '../../src');

describe('cleanText', () => {
  it('repairs text saved in the wrong encoding and leaves good text alone', () => {
    expect(cleanText('Tender prawns saut\u00c3\u00a9ed')).toBe('Tender prawns saut\u00e9ed');
    expect(cleanText('Chef\u00e2\u20ac\u2122s special')).toBe('Chef\u2019s special');
    expect(cleanText('Jalape\u00f1o \u20b9200 \u092c\u093f\u0930\u092f\u093e\u0928\u0940')).toBe('Jalape\u00f1o \u20b9200 \u092c\u093f\u0930\u092f\u093e\u0928\u0940');
  });
  it('drops placeholder text but never a name', () => {
    expect(cleanText('Demo Description')).toBeNull();
    expect(cleanText(' lorem ipsum dolor sit')).toBeNull();
    expect(cleanText('Description of a good curry')).toBe('Description of a good curry');
    expect(cleanRow({ id: '1', name: 'Demo Description', description: 'demo description.' })).toEqual({ id: '1', name: 'Demo Description', description: null });
  });
});

describe('public facts', () => {
  it('shows only configured identity lines', () => {
    const none = { name: null, form: null, address: null, supportPhone: null, grievanceName: null, grievanceDesignation: null, grievanceEmail: null, grievancePhone: null, fssai: null, gstin: null };
    expect(legalLines(none)).toEqual([]);
    expect(legalLines({ ...none, grievanceDesignation: 'Manager' })).toEqual([]);
    expect(legalLines({ ...none, name: 'Example Foods', grievanceName: 'Test Person', grievanceDesignation: 'Manager' })).toEqual([
      { label: 'Legal name', value: 'Example Foods' },
      { label: 'Grievance officer', value: 'Test Person, Manager' }
    ]);
    expect(legalLines({ ...none, name: 'Example Foods', form: 'Partnership firm', grievanceName: 'Test Person', grievanceEmail: 'officer@example.in' }).map((l) => l.value)).toEqual(['Example Foods (Partnership firm)', 'Test Person, officer@example.in']);
  });
  it('shows an FSSAI number only when it is well-formed and not expired', () => {
    const now = new Date('2026-12-28T06:00:00Z');
    expect(publicFssai('1000 0000 000000', '2027-06-01', null, now)).toBe('10000000000000');
    expect(publicFssai('10000000000000', '2026-12-01', '2026-12-20', now)).toBeNull();
    expect(publicFssai('123', '2027-06-01', null, now)).toBeNull();
    expect(publicFssai(null, null, null, now)).toBeNull();
    // No end date: only with the day it was seen as active on FoSCoS.
    expect(publicFssai('10000000000000', null, null, now)).toBeNull();
    expect(publicFssai('10000000000000', null, '2026-12-28', now)).toBe('10000000000000');
    expect(publicFssai('10000000000000', null, '2026-12-30', now)).toBeNull();
  });
  it('gives a rating only to restaurants that have one', async () => {
    queryRaw.mockResolvedValue([{ restaurantId: 'a', average: 3.44, count: 2 }]);
    const ratings = await loadRatings();
    expect(ratings.get('a')).toEqual({ average: '3.4', count: 2 });
    expect(ratings.has('b')).toBe(false);
  });
  it('has no old brand name or invented figures on the public pages', () => {
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((n) => {
        const f = path.join(dir, n);
        return statSync(f).isDirectory() ? files(f) : /\.tsx?$/.test(f) ? [f] : [];
      });
    const mine = [
      ...['about', 'brand', 'careers', 'category', 'contact', 'delivery', 'partner-terms', 'pricing', 'refunds', 'restaurants', 'terms'].flatMap((d) => files(path.join(SRC, 'app/(customer)', d))),
      ...files(path.join(SRC, 'components/landing')),
      path.join(SRC, 'app/(customer)/page.tsx'),
      path.join(SRC, 'app/(customer)/r/[slug]/page.tsx'),
      path.join(SRC, 'app/(customer)/r/[slug]/page-data.ts'),
      path.join(SRC, 'components/auth/marketing-panel.tsx')
    ];
    for (const f of mine) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/Reshee|~35|independent (restaurants|riders)|FSSAI-verified|Insurance cover|Trusted by|PRIOR_MEAN|ratingManual/);
    }
  });
  it('publishes security.txt with a way to reach us and a future expiry', async () => {
    const text = await securityTxt().text();
    expect(text).toMatch(/^Contact: (mailto:\S+@\S+|https:\/\/\S+\/contact)$/m);
    expect(new Date(text.match(/^Expires: (.+)$/m)![1]!).getTime()).toBeGreaterThan(Date.now());
  });
});

describe('legal pages', () => {
  const render = async (name: string) => {
    const { default: Page } = await import(`../../src/app/(customer)/${name}/page.tsx`);
    return renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
  };
  it('render with one H1 each and no empty identity lines', async () => {
    for (const name of ['about', 'careers', 'contact', 'cookies', 'delivery', 'partner-terms', 'pricing', 'privacy', 'refunds', 'terms']) {
      const html = await render(name);
      expect(html.match(/<h1/g), name).toHaveLength(1);
      expect(html, name).not.toMatch(/undefined|Legal name: <|\[object|mailto:/); // no mailbox is set in a test
      if (name !== 'about') expect(html, name).toContain(name === 'contact' ? 'Contact form' : '/contact');
    }
  });
  it('partner terms state the rates and an example that adds up', async () => {
    const html = (await render('partner-terms')).replace(/<!-- -->/g, '');
    // \u20b9500 food, \u20b950 discount: 15% of 450 = 67.50, GST 18% = 12.15, together 79.65.
    for (const text of ['15%', '18%', '\u20b9450.00', '\u20b967.50', '\u20b912.15', '\u20b979.65']) expect(html).toContain(text);
    expect(await render('pricing')).toContain('/partner-terms');
  });
});

describe('button contrast', () => {
  it('white on the primary colour is at least 4.5:1, also on hover', () => {
    const css = readFileSync(path.join(SRC, 'styles/globals.css'), 'utf8');
    const [h, s, l] = css.match(/--primary: (\d+) (\d+)% (\d+)%/)!.slice(1).map(Number) as [number, number, number];
    const rgb = [0, 8, 4].map((n) => {
      const k = (n + h / 30) % 12;
      const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
      return l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    });
    const contrastWithWhite = (c: number[]) => {
      const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
      return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
    };
    expect(contrastWithWhite(rgb)).toBeGreaterThanOrEqual(4.5);
    expect(contrastWithWhite(rgb.map((v) => v * 0.9 + 0.1))).toBeGreaterThanOrEqual(4.5); // hover:bg-primary/90
  });
});

describe('image resizing', () => {
  afterEach(() => vi.restoreAllMocks());

  it('asks for a resized copy only of our own pictures and Unsplash', () => {
    expect(imageLoader({ src: '/uploads/menu/1-a_b.jpg', width: 640 })).toBe('/img/640/uploads/menu/1-a_b.jpg');
    expect(imageLoader({ src: 'https://images.unsplash.com/photo-1?w=1600', width: 384 })).toBe('https://images.unsplash.com/photo-1?w=384&q=75');
    expect(imageLoader({ src: 'https://plus.unsplash.com/premium_photo-1?w=800', width: 96 })).toBe('https://plus.unsplash.com/premium_photo-1?w=96&q=75');
    for (const src of ['/uploads/rider-kyc/1.jpg', '/uploads/a.mp4', '/uploads/../x.jpg', '/icon.svg', 'https://cdn.example.com/a.jpg']) {
      expect(imageLoader({ src, width: 640 }), src).toBe(src);
      expect(imageSrcSet(src)).toBeUndefined();
    }
  });

  it('resizes, caches, and refuses anything else', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'img-'));
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    await mkdir(path.join(root, 'public/uploads/menu'), { recursive: true });
    await writeFile(
      path.join(root, 'public/uploads/menu/a.jpg'),
      await sharp({ create: { width: 1000, height: 500, channels: 3, background: '#c33' } }).jpeg().toBuffer()
    );
    await writeFile(path.join(root, 'public/uploads/menu/broken.jpg'), 'not a picture');
    const get = (w: string, ...p: string[]) => resize(new Request('http://x/'), { params: Promise.resolve({ w, path: p }) });

    const ok = await get('256', 'uploads', 'menu', 'a.jpg');
    expect(ok.headers.get('content-type')).toBe('image/webp');
    expect(await sharp(Buffer.from(await ok.arrayBuffer())).metadata()).toMatchObject({ width: 256, height: 128 });

    // A rush of visitors: the same picture is made once, and a long queue gets the original, not more work.
    const same = await Promise.all(Array.from({ length: 60 }, () => get('384', 'uploads', 'menu', 'a.jpg')));
    expect(same.every((r) => r.status === 200)).toBe(true);
    for (let i = 0; i < 60; i++) await copyFile(path.join(root, 'public/uploads/menu/a.jpg'), path.join(root, `public/uploads/menu/r${i}.jpg`));
    const rush = await Promise.all(Array.from({ length: 60 }, (_, i) => get('384', 'uploads', 'menu', `r${i}.jpg`)));
    const busy = rush.filter((r) => r.status === 302);
    expect(busy.length).toBeGreaterThan(0);
    expect(busy[0].headers.get('cache-control')).toBe('no-store');
    expect(rush.filter((r) => r.status === 200).length).toBe(60 - busy.length);
    expect((await get('384', 'uploads', 'menu', 'r59.jpg')).status).toBe(200); // and the queue is free again

    expect((await get('257', 'uploads', 'menu', 'a.jpg')).status).toBe(404);
    expect((await get('256', 'uploads', '..', 'secret.jpg')).status).toBe(404);
    expect((await get('256', 'uploads', 'rider-kyc', 'a.jpg')).status).toBe(404);
    expect((await get('256', 'uploads', 'menu', 'missing.jpg')).status).toBe(404);
    expect((await get('256', 'uploads', 'menu', 'broken.jpg')).headers.get('location')).toBe('/uploads/menu/broken.jpg');
  });
});
