/**
 * POST /api/signup/upload: public picture upload for the restaurant signup form,
 * where there is no account yet. Same form fields (`file`, `folder`) and reply
 * (`{ url, key }` or `{ error, code }`) as /api/admin/upload, but images only,
 * recognised by decoding the content; the name and type sent are ignored.
 * The middleware applies the origin check and the general per-IP limit first.
 */
import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { storage } from '@/server/storage';
import { log } from '@/server/log';
import { rateLimit } from '@/server/http/rate-limit';
import { pruneSignupUploads, SIGNUP_UPLOADS_CAP_BYTES } from '@/server/signup-uploads';

export const runtime = 'nodejs';
const MAX_BYTES = 5 * 1024 * 1024;
const FOLDERS = new Set(['signup/logos', 'signup/covers', 'signup/menu-items']);
const EXT: Record<string, string> = { jpeg: 'jpg', png: 'png', webp: 'webp', gif: 'gif' };
const TOO_LARGE = `File is too large. The maximum is ${MAX_BYTES / 1024 / 1024} MB.`;

function jsonError(status: number, error: string, code: string): Response {
  return Response.json({ error, code }, { status });
}

/** File extension for a real JPEG, PNG, WebP, GIF or AVIF; null for anything else. */
async function imageExt(buf: Buffer): Promise<string | null> {
  const m = await sharp(buf, { limitInputPixels: 100_000_000 }).metadata().catch(() => null);
  if (!m?.format) return null;
  return m.format === 'heif' && m.compression === 'av1' ? 'avif' : EXT[m.format] ?? null;
}

export async function POST(req: NextRequest) {
  for (const [name, limit, windowMs] of [['signup-upload-hour', 30, 3_600_000], ['signup-upload-day', 60, 86_400_000]] as const) {
    const rl = await rateLimit(req, { name, limit, windowMs });
    if (!rl.ok) return jsonError(429, 'Too many pictures uploaded. Please try again later, or send the form without pictures.', 'upload/rate_limited');
  }
  // Refuse before the body is read into memory (1 MB allowance for the form around the file).
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES + 1024 * 1024) return jsonError(413, TOO_LARGE, 'upload/too_large');

  const form = await req.formData().catch(() => null);
  if (!form) return jsonError(400, 'Upload payload was not a valid multipart form.', 'upload/bad_body');
  const file = form.get('file');
  if (!(file instanceof Blob)) return jsonError(400, 'No file attached to the upload.', 'upload/missing_file');
  if (file.size === 0) return jsonError(400, 'The uploaded file is empty.', 'upload/empty_file');
  if (file.size > MAX_BYTES) return jsonError(413, TOO_LARGE, 'upload/too_large');

  const buf = Buffer.from(await file.arrayBuffer());
  const ext = await imageExt(buf);
  if (!ext) return jsonError(415, 'That file is not a picture we can read. Please upload JPEG, PNG, WebP, GIF or AVIF.', 'upload/bad_type');

  const full = 'Picture uploads are full right now. Please send the form without pictures and add them after approval.';
  const daily = await rateLimit(req, { name: 'signup-upload-all-day', limit: 500, windowMs: 86_400_000, ignoreIp: true });
  if (!daily.ok) return jsonError(429, full, 'upload/rate_limited');

  try {
    if ((await pruneSignupUploads()) + buf.length > SIGNUP_UPLOADS_CAP_BYTES) return jsonError(503, full, 'upload/storage_full');
    const asked = String(form.get('folder') ?? '');
    const folder = FOLDERS.has(asked) ? asked : 'signup/misc';
    const { url, key } = await storage().put({ name: `upload.${ext}`, type: `image/${ext === 'jpg' ? 'jpeg' : ext}`, data: buf }, { folder });
    log.info({ size: buf.length, key }, 'signup upload succeeded');
    return Response.json({ url, key });
  } catch (e) {
    log.error({ err: e, size: buf.length }, 'signup upload: could not save');
    return jsonError(500, 'The file could not be saved. Please try again.', 'upload/storage_error');
  }
}
