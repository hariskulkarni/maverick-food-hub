/**
 * POST /api/uploads — customer-facing image upload (order-feedback photos).
 *
 * The feedback dialog (apps/web/src/app/(customer)/orders/feedback-dialog.tsx)
 * uploads here. This mirrors /api/admin/upload's validation + storage flow, but:
 *   • authenticates the CUSTOMER session (any signed-in user) instead of an
 *     admin/kitchen/super role, and
 *   • force-scopes every file under feedback/<userId>/ — the client-supplied
 *     folder is ignored, so a customer can never write elsewhere in /uploads.
 *
 * Returns { url, key } (the shape <ImageUploader> expects).
 */
import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { sniffExt, storage } from '@/server/storage';
import { auth } from '@/server/auth';
import { log } from '@/server/log';
import { rateLimit } from '@/server/http/rate-limit';

export const runtime = 'nodejs';
const MAX_BYTES = 8 * 1024 * 1024; // 8 MB
const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);

function jsonError(status: number, error: string, code: string): Response {
  return new Response(JSON.stringify({ error, code }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return jsonError(401, 'Please sign in to upload a photo.', 'upload/unauthenticated');
  }
  // Per person, on any network: 30 photos a day also caps the disk one account can fill.
  for (const [name, limit, windowMs] of [['upload-hour', 15, 3_600_000], ['upload-day', 30, 86_400_000]] as const) {
    const rl = await rateLimit(req, { name, limit, windowMs, key: session.user.id, ignoreIp: true });
    if (!rl.ok) return jsonError(429, 'You have uploaded a lot of photos. Please try again later.', 'upload/rate_limited');
  }
  // Refuse before the body is read into memory (1 MB allowance for the form around the file).
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES + 1024 * 1024) {
    return jsonError(413, `File is too large — max ${MAX_BYTES / 1024 / 1024} MB.`, 'upload/too_large');
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return jsonError(400, 'Upload payload was not a valid multipart form.', 'upload/bad_body');
  }

  const file = form.get('file');
  if (!(file instanceof Blob)) return jsonError(400, 'No file attached to the upload.', 'upload/missing_file');
  if (file.size === 0) return jsonError(400, 'The uploaded file is empty.', 'upload/empty_file');
  if (file.size > MAX_BYTES) {
    return jsonError(413, `File is too large — max ${MAX_BYTES / 1024 / 1024} MB.`, 'upload/too_large');
  }

  const type = file.type || 'application/octet-stream';
  if (!ALLOWED.has(type)) {
    return jsonError(415, `Unsupported file type "${type}". Please upload JPEG, PNG, WebP, GIF, or AVIF.`, 'upload/bad_type');
  }

  // Decode and re-save: proves it is a picture, and drops the phone's GPS position and other metadata
  // (these photos can be shown publicly). rotate() keeps the photo upright once its EXIF tag is gone.
  const data = Buffer.from(await file.arrayBuffer());
  const buf = sniffExt(data)
    ? await sharp(data, { limitInputPixels: 100_000_000 })
        .rotate()
        .resize({ width: 2560, height: 2560, fit: 'inside', withoutEnlargement: true })
        .toBuffer()
        .catch(() => null)
    : null;
  if (!buf) return jsonError(415, 'That file is not a picture we can read. Please upload JPEG, PNG, WebP, GIF, or AVIF.', 'upload/bad_type');
  // Force a per-customer feedback folder; ignore any client-supplied folder so a
  // customer can never write outside their own feedback tree.
  const folder = `feedback/${session.user.id}`;

  try {
    const { url, key } = await storage().put({ name: 'photo', type, data: buf }, { folder });
    log.info({ actorId: session.user.id, size: buf.length, type, key }, 'customer feedback upload succeeded');
    return Response.json({ url, key });
  } catch (e) {
    log.error({ err: e, actorId: session.user.id, size: buf.length }, 'customer upload: storage driver threw');
    return jsonError(500, 'The file could not be saved. Please try again.', 'upload/storage_error');
  }
}
