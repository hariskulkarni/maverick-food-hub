/**
 * POST /api/rider/dedicated   { restaurantId, accept }
 *
 * The rider answers a restaurant that asked them to ride only for it (POST /api/admin/dedicated-riders).
 * Only a yes makes the change. `restaurantId` is the one the rider saw, so a newer question is never answered by mistake.
 */
import { z } from 'zod';
import { auth, riderForbidden } from '@/server/rider-auth';
import { prisma } from '@/server/db';
import { audit } from '@/server/audit';
import { codCashInHand } from '@/server/rider-cod';
import { requestMeta } from '@/server/http/client-ip';
import { parseOrJsonError } from '@/server/zod-helpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ restaurantId: z.string().min(1), accept: z.boolean() });

export async function POST(req: Request) {
  const session = await auth();
  if (session?.user.role !== 'RIDER') return riderForbidden();
  const body = parseOrJsonError(Body, await req.json().catch(() => null));
  if (body instanceof Response) return body;
  const rider = await prisma.riderProfile.findUnique({ where: { userId: session.user.id }, select: { id: true } });
  if (!rider) return new Response('No rider profile', { status: 404 });

  if (body.accept && (await codCashInHand(prisma, rider.id)) > 0) {
    return Response.json({ error: 'You still hold cash that belongs to Flavrly. Hand it in first, then accept.' }, { status: 409 });
  }
  const answered = await prisma.riderProfile.updateMany({
    where: { id: rider.id, riderType: 'FLEET', dedicatedAskedRestaurantId: body.restaurantId },
    data: { dedicatedAskedRestaurantId: null, ...(body.accept ? { riderType: 'DEDICATED', dedicatedRestaurantId: body.restaurantId } : {}) },
  });
  if (answered.count === 0) return Response.json({ error: 'This question is no longer open. Refresh the page.' }, { status: 409 });
  await audit('rider.dedicated.answer', {
    actorId: session.user.id, actorRole: 'RIDER', restaurantId: body.restaurantId, entityType: 'RiderProfile', entityId: rider.id,
    after: { accepted: body.accept }, ...requestMeta(req.headers),
  });
  return Response.json({ ok: true });
}
