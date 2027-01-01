import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { publicPicture } from '@/server/public-picture';
import { tutorialSize } from '@/lib/tutorial-sizes';

const photo = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#c33' } });

describe('publicPicture', () => {
  it('turns a sideways phone photo upright, makes it smaller and drops its metadata', async () => {
    const raw = await photo(4000, 3000).withExif({ IFD0: { Make: 'Phone' } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const m = await sharp((await publicPicture(raw))!).metadata();
    expect([m.format, m.width, m.height, m.orientation, m.exif]).toEqual(['jpeg', 1920, 2560, undefined, undefined]);
  });
  it('never enlarges, keeps a PNG logo see-through, and saves AVIF as WebP', async () => {
    const png = await sharp({ create: { width: 40, height: 20, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    expect(await sharp((await publicPicture(png))!).metadata()).toMatchObject({ format: 'png', width: 40, hasAlpha: true });
    expect((await sharp((await publicPicture(await photo(40, 20).avif().toBuffer()))!).metadata()).format).toBe('webp');
  });
  it('leaves a moving GIF as it is and refuses what is not a picture', async () => {
    const gif = await sharp([await photo(8, 8).png().toBuffer(), await photo(8, 8).negate().png().toBuffer()], { join: { animated: true } }).gif().toBuffer();
    expect((await sharp(gif).metadata()).pages).toBe(2);
    expect(await publicPicture(gif)).toBe(gif);
    for (const bad of ['<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>', '\xff\xd8\xff not really a photo', '']) {
      expect(await publicPicture(Buffer.from(bad, 'latin1'))).toBeNull();
    }
  });
});

it('knows the size of every tutorial picture', async () => {
  const dir = path.resolve(__dirname, '../../public/tutorials');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.webp'))) {
    const { width, height } = await sharp(path.join(dir, f)).metadata();
    expect(tutorialSize(`https://flavrly.in/tutorials/${f}`), f).toEqual({ width, height });
  }
  expect(tutorialSize('/uploads/a.webp')).toEqual({});
});
