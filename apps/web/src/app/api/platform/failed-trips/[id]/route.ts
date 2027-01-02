/**
 * PATCH /api/platform/failed-trips/:assignmentId
 * Body: { pay: true } | { pay: false, reason: string }
 *
 * Staff decide once about a trip that failed after pickup: pay the rider the full amount fixed for it, or record
 * that it was the rider's fault. The rider gets a message either way. Super-admin only, audited.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { requestMeta } from '@/server/http/client-ip';
import { tellRider } from '@/server/rider-messaging';
import { decideFailedTrip } from '@/server/rider-trip-pay';
import { parseOrJsonError } from '@/server/zod-helpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ pay: z.boolean(), reason: z.string().trim().max(300).optional() }).refine((b) => b.pay || (b.reason ?? '').length >= 3, {
  message: 'Write the reason. The rider gets it in a message.',
  path: ['reason'],
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { id } = await params;
  const body = parseOrJsonError(Body, await req.json().catch(() => null));
  if (body instanceof Response) return body;

  const trip = await decideFailedTrip(id, body.pay);
  if (!trip) return Response.json({ error: 'This trip is already decided, or there is nothing to pay. Refresh the page.' }, { status: 409 });
  await audit(body.pay ? 'rider.failed_trip.pay' : 'rider.failed_trip.fault', {
    actorId: gate.user.id, actorRole: gate.user.role, entityType: 'RiderAssignment', entityId: id,
    after: { riderId: trip.riderId, amount: body.pay ? trip.amount : 0, reason: body.reason ?? null }, ...requestMeta(req.headers),
  });
  const riderTold = await tellRider(
    trip.riderId,
    body.pay
      ? `Order ${trip.code} could not be delivered, and it was not your fault. We added ₹${trip.amount} to your earnings.`
      : `You are not paid for order ${trip.code}, which was not delivered. Reason: ${body.reason!.replace(/[.\s]+$/, '')}. If this is not right, raise a Payment ticket in Help & Support.`,
  );
  return Response.json({ ok: true, riderTold });
}
