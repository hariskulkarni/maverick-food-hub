/**
 * PATCH /api/platform/riders/:id/dispatch
 * Body: { riderType: 'FLEET' | 'DEDICATED', dedicatedRestaurantId?: string }
 *
 * Switches a rider between the shared fleet pool and a restaurant-dedicated
 * assignment. When DEDICATED, `dedicatedRestaurantId` is required and must
 * resolve to a real restaurant; when FLEET, it is nulled out. Audited.
 */
import { NextRequest } from 'next/server';
import { parseJsonBody } from '@/server/http/validate';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { CASH_BEFORE_DEDICATED_ERROR, codCashInHand } from '@/server/rider-cod';
import { requireSuperAdminApi } from '@/server/api-auth';
import { auth } from '@/server/auth';
import { audit } from '@/server/audit';
import { clientIp } from '@/server/http/client-ip';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({
  riderType: z.enum(['FLEET', 'DEDICATED']),
  dedicatedRestaurantId: z.string().optional().nullable()
}).refine(
  (v) => v.riderType === 'FLEET' || (!!v.dedicatedRestaurantId && v.dedicatedRestaurantId.trim().length > 0),
  { message: 'dedicatedRestaurantId is required when riderType is DEDICATED', path: ['dedicatedRestaurantId'] }
);

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const session = await auth();
  const { id } = await params;
  const input = await parseJsonBody(req, Body);
  if (!input.ok) return input.response;
  const data = input.data;

  const before = await prisma.riderProfile.findUnique({
    where: { id },
    select: { id: true, riderType: true, dedicatedRestaurantId: true }
  });
  if (!before) return new Response('Rider not found', { status: 404 });

  if (before.riderType === 'FLEET' && data.riderType === 'DEDICATED' && (await codCashInHand(prisma, id)) > 0) {
    return new Response(CASH_BEFORE_DEDICATED_ERROR, { status: 409 });
  }

  let dedicatedRestaurantId: string | null = null;
  if (data.riderType === 'DEDICATED') {
    const restaurant = await prisma.restaurant.findUnique({
      where: { id: data.dedicatedRestaurantId! },
      select: { id: true }
    });
    if (!restaurant) return new Response('Restaurant not found', { status: 404 });
    dedicatedRestaurantId = restaurant.id;
  }

  const after = await prisma.riderProfile.update({
    where: { id },
    data: { riderType: data.riderType, dedicatedRestaurantId }
  });

  await audit('rider.dispatch.update', {
    actorId: session?.user?.id,
    actorRole: session?.user?.role,
    entityType: 'RiderProfile',
    entityId: id,
    before: { riderType: before.riderType, dedicatedRestaurantId: before.dedicatedRestaurantId },
    after: { riderType: after.riderType, dedicatedRestaurantId: after.dedicatedRestaurantId },
    ipAddress: clientIp(req.headers) ?? null,
    userAgent: req.headers.get('user-agent') ?? null
  });

  return Response.json({
    id: after.id,
    riderType: after.riderType,
    dedicatedRestaurantId: after.dedicatedRestaurantId
  });
}
