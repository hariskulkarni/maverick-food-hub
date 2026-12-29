/** Runs the real script on a temporary folder. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const web = path.resolve(__dirname, '../..');
let dir: string;
let outside: string;
const at = (n: string) => path.join(dir, n);
const run = (...args: string[]) => execFileSync(path.join(web, 'node_modules/.bin/tsx'), ['scripts/strip-upload-gps.ts', dir, ...args], { cwd: web, encoding: 'utf8' });
const picture = () => sharp({ create: { width: 40, height: 20, channels: 3, background: 'red' } });
const GPS = { IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '12/1 58/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '77/1 35/1 0/1' } };

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'strip-'));
  outside = mkdtempSync(path.join(tmpdir(), 'strip-out-'));
  for (const f of ['jpeg', 'png', 'webp', 'avif'] as const) writeFileSync(at(`gps.${f}`), await picture().withExif(GPS).toFormat(f).toBuffer());
  writeFileSync(at('turned.jpg'), await picture().jpeg().withMetadata({ orientation: 6 }).toBuffer());
  writeFileSync(at('plain.jpg'), await picture().jpeg().toBuffer());
  writeFileSync(at('broken.jpg'), 'not a picture');
  writeFileSync(path.join(outside, 'x.jpg'), await picture().withExif(GPS).jpeg().toBuffer());
  symlinkSync(path.join(outside, 'x.jpg'), at('link.jpg'));
});
afterAll(() => { rmSync(dir, { recursive: true }); rmSync(outside, { recursive: true }); });

it('changes nothing until --apply, then removes the position and keeps the picture', async () => {
  const names = readdirSync(dir).sort();
  const all = () => Object.fromEntries(names.map((n) => [n, readFileSync(at(n)).toString('base64')]));
  const before = all();
  expect((await sharp(at('gps.jpeg')).metadata()).exif).toBeDefined();

  expect(run()).toContain('would clean 5, nothing to remove 1, not changed 1 (dry run');
  expect(all()).toEqual(before);

  expect(run('--apply')).toContain('cleaned 5, nothing to remove 1, not changed 1');
  const after = all();
  expect(readdirSync(dir).sort()).toEqual(names);
  for (const n of ['plain.jpg', 'broken.jpg', 'link.jpg']) expect(after[n]).toBe(before[n]);
  for (const [n, format] of [['gps.jpeg', 'jpeg'], ['gps.png', 'png'], ['gps.webp', 'webp'], ['gps.avif', 'heif']]) {
    const m = await sharp(readFileSync(at(n))).metadata();
    expect(m).toMatchObject({ format, width: 40, height: 20 });
    expect(m.exif).toBeUndefined();
  }
  expect(await sharp(readFileSync(at('turned.jpg'))).metadata()).toMatchObject({ width: 20, height: 40 });
  expect(run('--apply')).toContain('cleaned 0');
}, 60_000);

it('refuses an option it does not know', () => {
  expect(() => run('--aply')).toThrow();
});
