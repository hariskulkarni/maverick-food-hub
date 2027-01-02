/**
 * GET /uploads/…  — a public upload that `next start` does not know yet.
 * Next serves a file in public/ by itself only when it was there at start; a newer one comes here.
 * On the customer host nginx answers /uploads/ from disk and this is not reached.
 */
import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { logReadError } from '@/server/storage';

export const runtime = 'nodejs';

/** What storage.ts can store, without .bin. Nothing here can run a script. */
const TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.pdf': 'application/pdf'
};

const notFound = () => new Response('Not found', { status: 404 });

/** The real file behind the address, or null when it is not a public upload. */
async function findUpload(parts: string[]): Promise<{ file: string; size: number } | null> {
  // No dot file, no "..", no separator or % inside a part.
  if (!parts.every((p) => /^[\w-][\w.-]*$/.test(p))) return null;
  try {
    const root = await fs.realpath(path.join(process.cwd(), 'public', 'uploads')); // may itself be a link
    const file = await fs.realpath(path.join(root, ...parts));
    const inside = path.relative(root, file);
    // A link must not lead out of the folder, and rider papers are private (see kyc-files.ts).
    if (inside.startsWith('..') || path.isAbsolute(inside) || /^rider-kyc(?:[\\/]|$)/i.test(inside)) return null;
    const stat = await fs.stat(file);
    return stat.isFile() && TYPES[path.extname(file).toLowerCase()] ? { file, size: stat.size } : null;
  } catch (e) {
    // Anyone can ask for a name that cannot exist; that must not fill the error log.
    return /^(?:ENOTDIR|ENAMETOOLONG)$/.test((e as NodeJS.ErrnoException).code ?? '') ? null : logReadError(e);
  }
}

/** One byte range, which video players ask for. Null: send the whole file. */
function parseRange(header: string | null, size: number): { start: number; end: number } | 'bad' | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header ?? '');
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (m[1] && m[2] && Number(m[2]) < start) return null; // not a valid range: ignored, as the standard says
  return start < size ? { start, end } : 'bad';
}

async function serve(req: Request, parts: string[]): Promise<Response> {
  const found = await findUpload(parts);
  if (!found) return notFound();
  const { file, size } = found;
  const headers = new Headers({
    'Content-Type': TYPES[path.extname(file).toLowerCase()],
    // As in deploy/nginx.conf: pictures and videos still show in a page, opening the address downloads.
    'Content-Disposition': 'attachment',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'public, max-age=2592000, immutable',
    'Accept-Ranges': 'bytes'
  });
  const range = req.method === 'GET' ? parseRange(req.headers.get('range'), size) : null;
  if (range === 'bad') return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}`, 'Cache-Control': 'no-store' } });
  const { start, end } = range ?? { start: 0, end: size - 1 };
  headers.set('Content-Length', String(end - start + 1));
  if (range) headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  const body = req.method === 'HEAD' || size === 0 ? null : (Readable.toWeb(createReadStream(file, { start, end })) as unknown as ReadableStream<Uint8Array>);
  return new Response(body, { status: range ? 206 : 200, headers });
}

type Ctx = { params: Promise<{ path: string[] }> };
export const GET = async (req: Request, { params }: Ctx) => serve(req, (await params).path);
export const HEAD = GET;
