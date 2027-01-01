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

// The server has 8 GB for everything it runs: two pictures at a time, one thread each, and a short queue.
const MAX_AT_ONCE = 2;
const MAX_WAITING = 40;
sharp.concurrency(1);
let running = 0;
const waiting: (() => void)[] = [];
const inFlight = new Map<string, Promise<Buffer>>();

async function resize(file: string, width: number): Promise<Buffer> {
  if (running >= MAX_AT_ONCE) await new Promise<void>((go) => waiting.push(go)); // the place is handed over, not counted again
  else running++;
  try {
    return await sharp(file, { limitInputPixels: 100_000_000 })
      .rotate()
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 75 })
      .toBuffer();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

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
    // The same picture asked for many times at once is made once.
    let job = inFlight.get(cached);
    if (!job) {
      // Too busy: this time the browser gets the original instead of more work for the server.
      if (waiting.length >= MAX_WAITING) return new Response(null, { status: 302, headers: { Location: src, 'Cache-Control': 'no-store' } });
      job = resize(file, width).finally(() => inFlight.delete(cached));
      inFlight.set(cached, job);
    }
    try {
      body = await job;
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
      // An upload never changes under the same name; a banner file can be replaced.
      'Cache-Control': `public, max-age=2592000${src.startsWith('/uploads/') ? ', immutable' : ''}`,
      'X-Content-Type-Options': 'nosniff'
    }
  });
}
