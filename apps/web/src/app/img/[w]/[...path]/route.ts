/**
 * GET /img/<width>/uploads/… or /banners/…  — the same picture, resized to a WebP of that width.
 * The path keeps the file extension, so the middleware and Cloudflare treat it as a static asset.
 */
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { IMAGE_WIDTHS, RESIZABLE } from '@/lib/image-loader';

export const runtime = 'nodejs';

// shortcut: grows with the number of images, cleared by the .next/cache system cleanup; add a size cap if that is not enough.
const CACHE_DIR = path.join(process.cwd(), process.env.BUILD_DIST_DIR || '.next', 'cache', 'img');

export async function GET(_req: Request, { params }: { params: Promise<{ w: string; path: string[] }> }) {
  const p = await params;
  const width = Number(p.w);
  const src = `/${p.path.join('/')}`;
  if (!IMAGE_WIDTHS.includes(width) || !RESIZABLE.test(src)) return new Response('Not found', { status: 404 });

  const file = path.join(process.cwd(), 'public', src);
  const stat = await fs.stat(file).catch(() => null);
  if (!stat?.isFile()) return new Response('Not found', { status: 404 });

  const cached = path.join(CACHE_DIR, `${createHash('sha256').update(`${src}|${stat.mtimeMs}|${width}`).digest('hex')}.webp`);
  let body: Buffer | null = await fs.readFile(cached).catch(() => null);
  if (!body) {
    try {
      body = await sharp(file, { limitInputPixels: 100_000_000 })
        .rotate()
        .resize({ width, withoutEnlargement: true })
        .webp({ quality: 75 })
        .toBuffer();
    } catch {
      // Not a picture sharp can read: let the browser try the original.
      return new Response(null, { status: 302, headers: { Location: src } });
    }
    const tmp = `${cached}.${process.pid}.${Math.random().toString(36).slice(2)}`;
    await fs.mkdir(CACHE_DIR, { recursive: true })
      .then(() => fs.writeFile(tmp, body!))
      .then(() => fs.rename(tmp, cached))
      .catch(() => {}); // a full disk must not break the picture
  }
  return new Response(new Uint8Array(body), {
    headers: {
      'Content-Type': 'image/webp',
      'Cache-Control': 'public, max-age=2592000',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}
