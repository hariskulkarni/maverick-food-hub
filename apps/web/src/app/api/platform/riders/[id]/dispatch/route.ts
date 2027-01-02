/**
 * PATCH /api/platform/riders/:id/dispatch
 * Body: { riderType: 'FLEET' | 'DEDICATED', dedicatedRestaurantId?: string }
 *
 * DEDICATED asks the rider to ride only for `dedicatedRestaurantId` (required);
 * the change is made when the rider says yes (POST /api/rider/dedicated).
 * FLEET ends a dedicated assignment and withdraws an open question. Audited.
 */
import { NextRequest } from 'next/server';
import { parseJsonBody } from '@/server/http/validate';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { askToBeDedicated, endDedicated } from '@/server/dedicated-request';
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
    include: { user: { select: { deletedAt: true, suspendedAt: true } }, dedicatedRestaurant: { select: { id: true, name: true } } }
  });
  if (!before) return new Response('Rider not found', { status: 404 });

  let riderTold: boolean | undefined;
  if (data.riderType === 'DEDICATED') {
    const restaurant = await prisma.restaurant.findUnique({
      where: { id: data.dedicatedRestaurantId! },
      select: { id: true, name: true }
    });
    if (!restaurant) return new Response('Restaurant not found', { status: 404 });
    const ask = await askToBeDedicated(before, restaurant);
    if ('error' in ask) return new Response(ask.error, { status: 409 });
    riderTold = await ask.told;
  } else if (before.riderType === 'DEDICATED' && before.dedicatedRestaurant) {
    const end = await endDedicated(id, before.dedicatedRestaurant);
    if ('refused' in end) {
      if (end.refused === 'gone') return new Response('This rider was just changed. Refresh the page.', { status: 409 });
      return new Response('This rider still has cash that belongs to the restaurant, or is delivering a cash order now. When the restaurant has the cash, use Waive on the Cash on delivery page. Then try again.', { status: 409 });
    }
  } else {
    await prisma.riderProfile.update({ where: { id }, data: { riderType: 'FLEET', dedicatedRestaurantId: null, dedicatedAskedRestaurantId: null } });
  }
  const after = await prisma.riderProfile.findUniqueOrThrow({
    where: { id },
    select: { id: true, riderType: true, dedicatedRestaurantId: true, dedicatedAskedRestaurantId: true }
  });

  await audit('rider.dispatch.update', {
    actorId: session?.user?.id,
    actorRole: session?.user?.role,
    entityType: 'RiderProfile',
    entityId: id,
    before: { riderType: before.riderType, dedicatedRestaurantId: before.dedicatedRestaurantId, dedicatedAskedRestaurantId: before.dedicatedAskedRestaurantId },
    after: { riderType: after.riderType, dedicatedRestaurantId: after.dedicatedRestaurantId, dedicatedAskedRestaurantId: after.dedicatedAskedRestaurantId },
    ipAddress: clientIp(req.headers) ?? null,
    userAgent: req.headers.get('user-agent') ?? null
  });

  return Response.json({ ...after, riderTold });
}
