/** /uploads/… for files `next start` does not know yet: only public uploads, with a fixed type, and byte ranges for video. */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import * as route from '@/app/uploads/[...path]/route';

const dir = mkdtempSync(path.join(tmpdir(), 'uploads-'));
const call = (p: string, headers: Record<string, string> = {}, method: 'GET' | 'HEAD' = 'GET') =>
  route[method](new Request('http://t/x', { method, headers }), { params: Promise.resolve({ path: p.split('/') }) });

beforeAll(() => {
  // public/uploads is itself a link, as it can be on the server.
  const real = path.join(dir, 'disk');
  for (const d of ['menu', 'rider-kyc/r1']) mkdirSync(path.join(real, d), { recursive: true });
  mkdirSync(path.join(dir, 'public'));
  symlinkSync(real, path.join(dir, 'public/uploads'));
  for (const f of ['menu/1-a.mp4', 'menu/1-a.gif', 'menu/x.svg', 'menu/x.html', 'menu/x.bin', 'menu/.hidden.png', 'rider-kyc/r1/1.jpg']) writeFileSync(path.join(real, f), '0123456789');
  writeFileSync(path.join(dir, 'secret.png'), 'secret');
  writeFileSync(path.join(dir, 'public/outside.png'), 'outside');
  symlinkSync(path.join(dir, 'secret.png'), path.join(real, 'menu/link.png'));
  symlinkSync(path.join(real, 'rider-kyc/r1/1.jpg'), path.join(real, 'menu/kyc.jpg'));
  symlinkSync(path.join(real, 'menu/x.html'), path.join(real, 'menu/page.png'));
  vi.spyOn(process, 'cwd').mockReturnValue(dir);
});
afterAll(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

it('serves a new upload with its own type, as a download when opened by itself', async () => {
  for (const [f, type] of [['menu/1-a.mp4', 'video/mp4'], ['menu/1-a.gif', 'image/gif']]) {
    const r = await call(f);
    expect([r.status, r.headers.get('content-type'), r.headers.get('x-content-type-options'), r.headers.get('content-disposition')]).toEqual([200, type, 'nosniff', 'attachment']);
    expect(await r.text()).toBe('0123456789');
  }
});

it('refuses everything else', async () => {
  const bad = ['menu/none.png', 'menu', 'menu/x.svg', 'menu/x.html', 'menu/x.bin', 'menu/.hidden.png', 'menu/link.png', 'menu/kyc.jpg', 'menu/page.png',
    'rider-kyc/r1/1.jpg', 'Rider-KYC/r1/1.jpg', 'menu/../rider-kyc/r1/1.jpg', '../outside.png', '../../secret.png', '..%2foutside.png', 'menu//1-a.gif', 'menu\\1-a.gif', 'menu/1-a.gif/x.png', `menu/${'a'.repeat(300)}.png`];
  for (const p of bad) expect([p, (await call(p)).status]).toEqual([p, 404]);
  expect(Object.keys(route).filter((k) => /^[A-Z]+$/.test(k)).sort()).toEqual(['GET', 'HEAD']);
});

it('answers byte ranges', async () => {
  const cases: [string, number, string | null, string][] = [
    ['bytes=0-1', 206, 'bytes 0-1/10', '01'],
    ['bytes=4-', 206, 'bytes 4-9/10', '456789'],
    ['bytes=-3', 206, 'bytes 7-9/10', '789'],
    ['bytes=8-99', 206, 'bytes 8-9/10', '89'],
    ['bytes=10-', 416, 'bytes */10', ''],
    ['bytes=-0', 416, 'bytes */10', ''],
    ['bytes=5-2', 200, null, '0123456789'],
    ['bytes=0-1,4-5', 200, null, '0123456789']
  ];
  for (const [range, status, contentRange, text] of cases) {
    const r = await call('menu/1-a.mp4', { range });
    expect([range, r.status, r.headers.get('content-range'), await r.text()]).toEqual([range, status, contentRange, text]);
  }
  const head = await call('menu/1-a.mp4', { range: 'bytes=0-1' }, 'HEAD');
  expect([head.status, head.headers.get('content-length'), head.body]).toEqual([200, '10', null]);
});
