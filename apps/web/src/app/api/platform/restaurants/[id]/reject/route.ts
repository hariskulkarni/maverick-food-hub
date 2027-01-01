import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { PLATFORM_RESTAURANT_ID } from '@/server/2fa';
import { requireSuperAdminApi } from '@/server/api-auth';
import { revalidateRestaurantSurfaces } from '@/server/revalidate';
import { audit } from '@/server/audit';
import { auth } from '@/server/auth';
import { clientIp } from '@/server/http/client-ip';
import { parseOrJsonError } from '@/server/zod-helpers';
import { notifyOwnerOfDecision } from '@/server/onboarding-notify';

// The owner is shown this reason, so it is required.
const Body = z.object({ reason: z.string().trim().min(3, 'Give the owner a reason').max(500) });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { id } = await params;
  const body = parseOrJsonError(Body, await req.json().catch(() => null));
  if (body instanceof Response) return body;
  const session = await auth();
  const before = await prisma.restaurant.findUnique({ where: { id }, select: { status: true } });
  if (!before || id === PLATFORM_RESTAURANT_ID) return new Response('Restaurant not found', { status: 404 });
  const r = await prisma.restaurant.update({
    where: { id },
    data: { status: 'REJECTED', rejectedReason: body.reason, approvedAt: null }
  });
  await audit('restaurant.reject', {
    actorId: session?.user?.id,
    actorRole: session?.user?.role,
    restaurantId: id,
    entityId: id,
    before,
    after: { status: r.status, rejectedReason: r.rejectedReason },
    ipAddress: clientIp(req.headers)
  });
  revalidateRestaurantSurfaces(r.slug);
  const ownerNotice = before.status === 'REJECTED' ? null : await notifyOwnerOfDecision(id, 'rejected');
  return Response.json({ ...r, ownerNotice });
}
