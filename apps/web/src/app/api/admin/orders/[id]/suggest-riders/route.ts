import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { suggestRiders } from '@/server/rider-allocator';
import { checkRiderEligibility } from '@/server/rider-eligibility';
import { requireOwnedOrderForAdmin } from '../../_helpers';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // C12: role gate + the order must belong to the caller's restaurant.
  const owned = await requireOwnedOrderForAdmin(id);
  if ('error' in owned) return owned.error;
  const [list, order] = await Promise.all([
    suggestRiders(id),
    prisma.order.findUniqueOrThrow({ where: { id }, include: { branch: { include: { restaurant: true } }, customer: { select: { isTestAccount: true } } } }),
  ]);
  // The same check as assignRider, so nobody is offered who would be refused.
  const checks = await Promise.all(list.map((r) => checkRiderEligibility(r.riderId, order, { requireOnline: true, ignoreFleetFallbackWindow: true })));
  return Response.json(list.filter((_, i) => checks[i].ok));
}
