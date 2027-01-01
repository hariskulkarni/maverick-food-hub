/**
 * POST /api/rider/assignments/[id]/photo
 * Multipart upload of proof-of-delivery photo. Stores via storage driver
 * and updates RiderAssignment.deliveryPhotoUrl.
 */
import { NextRequest } from 'next/server';
import { auth } from '@/server/rider-auth';
import { prisma } from '@/server/db';
import { storage } from '@/server/storage';
import { publicPicture } from '@/server/public-picture';
import { rateLimit } from '@/server/http/rate-limit';

export const runtime = 'nodejs';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (session?.user.role !== 'RIDER') return new Response('Forbidden', { status: 403 });
  const profile = await prisma.riderProfile.findUnique({ where: { userId: session.user.id } });
  const a = await prisma.riderAssignment.findUnique({ where: { id } });
  if (!a || !profile || a.riderId !== profile.id) return new Response('Not found', { status: 404 });
  // The photo is evidence: it cannot be swapped once the delivery is closed.
  if (a.status !== 'ACCEPTED' && a.status !== 'PICKED_UP') return new Response('This delivery is no longer active.', { status: 409 });
  const rl = await rateLimit(req, { name: 'rider-delivery-photo', key: profile.id, ignoreIp: true, limit: 30, windowMs: 60 * 60_000 });
  if (!rl.ok) return rl.response;

  const form = await req.formData().catch(() => null);
  if (!form) return new Response('Could not read the upload.', { status: 400 });
  const file = form.get('photo');
  if (!(file instanceof Blob)) return new Response('Missing photo', { status: 400 });
  if (file instanceof Blob && file.size > 8 * 1024 * 1024) return new Response('File too large (max 8 MB)', { status: 413 });
  const type = (file.type || 'image/jpeg').toLowerCase();
  if (!ALLOWED_TYPES.includes(type)) return new Response('Unsupported image type', { status: 415 });
  const raw = Buffer.from(await file.arrayBuffer());
  // Drops the phone's GPS position. HEIC may not decode here; keep the original then.
  const buf = (await publicPicture(raw)) ?? raw;
  const name = (file as File).name ?? 'delivery.jpg';

  const { url } = await storage().put({ name, type, data: buf }, { folder: `delivery-photos/${a.orderId}` });
  await prisma.riderAssignment.update({ where: { id }, data: { deliveryPhotoUrl: url } });
  return Response.json({ url });
}
