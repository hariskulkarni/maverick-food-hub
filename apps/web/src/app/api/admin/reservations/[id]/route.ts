/**
 * PATCH /api/admin/reservations/[id]
 *   body: { action: 'confirm' | 'deposit' | 'seat' | 'complete' | 'noshow' | 'cancel', reason?, ref? }
 *
 * Delegates lifecycle transitions to src/server/reservations.ts. The
 * reservation must belong to the signed-in admin's restaurant. ADMIN only.
 */
import { NextRequest } from 'next/server';
import { parseJsonBody } from '@/server/http/validate';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { requireRestaurantAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import {
  confirmReservation,
  markDepositReceived,
  markReservationSeated,
  markReservationCompleted,
  markReservationNoShow,
  cancelReservation
} from '@/server/reservations';
import { requireRestaurant } from '@/server/tenancy';
import { serialize } from '../_helpers';

export const dynamic = 'force-dynamic';

const Body = z.object({
  action: z.enum(['confirm', 'deposit', 'seat', 'complete', 'noshow', 'cancel']),
  reason: z.string().max(500).optional(),
  ref: z.string().max(120).optional()
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireRestaurantAdminApi();
  if (gate instanceof Response) return gate;
  const session = gate;
  const restaurant = await requireRestaurant();
  const { id } = await params;

  const existing = await prisma.reservation.findFirst({ where: { id, branch: { restaurantId: restaurant.id } } });
  if (!existing) return Response.json({ error: 'Reservation not found', reason: 'not_found' }, { status: 404 });

  const input = await parseJsonBody(req, Body);
  if (!input.ok) return input.response;
  const { action, reason, ref } = input.data;

  try {
    let updated;
    switch (action) {
      case 'confirm':
        updated = await confirmReservation(id);
        break;
      case 'deposit':
        updated = await markDepositReceived(id, ref);
        await audit('reservation.deposit_received', {
          actorId: session.user.id, restaurantId: restaurant.id, entityType: 'Reservation', entityId: id,
          before: { depositPaid: false }, after: { depositPaid: true, depositAmount: Number(updated.depositAmount) }
        });
        break;
      case 'seat':
        updated = await markReservationSeated(id);
        break;
      case 'complete':
        updated = await markReservationCompleted(id);
        break;
      case 'noshow':
        updated = await markReservationNoShow(id);
        break;
      case 'cancel':
        updated = await cancelReservation(id, session.user.id, reason);
        break;
    }
    return Response.json(serialize(updated));
  } catch (e: any) {
    return Response.json({ error: e?.message ?? 'Action failed', reason: 'action_failed' }, { status: 409 });
  }
}
