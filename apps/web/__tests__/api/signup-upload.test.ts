/** Public signup pictures: images only by content, limited, never overwriting, and unclaimed ones cannot fill the disk. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const h = vi.hoisted(() => ({ deny: '' as string, asked: [] as any[] }));
vi.mock('@/server/http/rate-limit', () => ({
  rateLimit: async (_r: Request, o: any) => { h.asked.push(o); return o.name === h.deny ? { ok: false, response: new Response(null, { status: 429 }) } : { ok: true, remaining: 1 }; },
}));
vi.mock('next-auth', () => ({ default: () => ({ auth: vi.fn() }) }));
vi.mock('@/server/auth.config', () => ({ authEdgeConfig: {} }));
vi.mock('@/server/log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { POST } from '@/app/api/signup/upload/route';
import { claimSignupUploads, pruneSignupUploads, SIGNUP_UPLOADS_CAP_BYTES } from '@/server/signup-uploads';
import { csrfGuard } from '@/server/http/csrf';
import { config } from '@/middleware';

let dir: string;
let png: Buffer;
beforeEach(async () => {
  h.deny = ''; h.asked.length = 0;
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'signup-upload-'));
  vi.spyOn(process, 'cwd').mockReturnValue(dir);
  png = await sharp({ create: { width: 4, height: 4, channels: 3, background: 'red' } }).png().toBuffer();
});
afterEach(async () => { vi.restoreAllMocks(); await fs.rm(dir, { recursive: true, force: true }); });

const send = (data: Buffer, name = 'logo.png', folder = 'signup/logos', type = 'image/png') => {
  const f = new FormData();
  f.append('file', new File([new Uint8Array(data)], name, { type }));
  f.append('folder', folder);
  return POST(new Request('http://x/api/signup/upload', { method: 'POST', body: f }) as any);
};
const disk = (url: string) => path.join(dir, 'public', url);

describe('POST /api/signup/upload', () => {
  it('stores a real picture and answers like the admin upload; the same file twice gets two addresses', async () => {
    const a = await (await send(png)).json();
    const b = await (await send(png)).json();
    expect(a).toEqual({ url: expect.stringMatching(/^\/uploads\/signup\/logos\/[\w-]+\.png$/), key: a.url.slice(1) });
    expect(b.url).not.toBe(a.url);
    expect(await fs.readFile(disk(a.url))).toEqual(png);
  });
  it('goes by content: the extension follows the picture, HTML and SVG named .png are refused', async () => {
    expect((await (await send(png, 'x.html', 'signup/covers', 'text/html')).json()).url).toMatch(/\.png$/);
    for (const bad of ['<html><script>1</script></html>', '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>']) {
      const r = await send(Buffer.from(bad));
      expect(r.status).toBe(415);
      expect(await r.json()).toMatchObject({ code: 'upload/bad_type', error: expect.any(String) });
    }
  });
  it('ignores any folder that is not one of the form\'s', async () => {
    expect((await (await send(png, 'a.png', '../../restaurants/other')).json()).url).toMatch(/^\/uploads\/signup\/misc\//);
  });
  it('refuses more than 5 MB', async () => {
    expect((await send(Buffer.alloc(5 * 1024 * 1024 + 1))).status).toBe(413);
  });
  it('has per-IP hour and day limits and one daily limit for everybody', async () => {
    await send(png);
    expect(h.asked.map((o) => [o.name, !!o.ignoreIp])).toEqual([['signup-upload-hour', false], ['signup-upload-day', false], ['signup-upload-all-day', true]]);
    for (const name of h.asked.map((o) => o.name)) {
      h.deny = name;
      expect((await send(png)).status).toBe(429);
    }
  });
  it('stops when the waiting folder is full', async () => {
    const { url } = await (await send(png)).json();
    await fs.truncate(disk(url), SIGNUP_UPLOADS_CAP_BYTES);
    expect((await send(png)).status).toBe(503);
  });
});

describe('unclaimed and claimed pictures', () => {
  it('deletes what waited over a week and keeps the rest', async () => {
    const old = (await (await send(png)).json()).url;
    const fresh = (await (await send(png)).json()).url;
    const past = new Date(Date.now() - 8 * 86_400_000);
    await fs.utimes(disk(old), past, past);
    expect(await pruneSignupUploads()).toBe(png.length);
    await expect(fs.stat(disk(old))).rejects.toThrow();
    await fs.stat(disk(fresh));
  });
  it('a sent form moves its pictures out of the waiting folder, and undo puts them back', async () => {
    const { url } = await (await send(png)).json();
    const other = '/uploads/restaurants/other/logos/a.png';
    const c = await claimSignupUploads([url, url, undefined, other, '/uploads/signup/logos/gone.png'], 'test-place');
    const to = c.url(url)!;
    expect(to).toMatch(/^\/uploads\/restaurants\/test-place\/logos\//);
    expect(await fs.readFile(disk(to))).toEqual(png);
    expect(await pruneSignupUploads()).toBe(0);
    expect([c.url(other), c.url(undefined), c.url('/uploads/signup/logos/gone.png')]).toEqual([other, undefined, undefined]);
    await c.undo();
    await fs.stat(disk(url));
  });
});

it('the middleware covers the route, and blocks other origins only', () => {
  expect(new RegExp(`^${config.matcher[0]}$`).test('/api/signup/upload')).toBe(true);
  const from = (origin: string) => csrfGuard(new Request('https://flavrly.in/api/signup/upload', { method: 'POST', headers: { origin, host: 'flavrly.in' } }) as any, '/api/signup/upload');
  expect(from('https://flavrly.in')).toBeNull();
  expect(from('https://evil.example')?.status).toBe(403);
});
