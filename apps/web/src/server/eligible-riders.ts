import { prisma } from './db';
import { suggestRiders } from './rider-allocator';
import { checkRiderEligibility } from './rider-eligibility';

/** Riders to offer staff for an order, best first. The same check as assignRider, so nobody is offered who would be refused. */
export async function eligibleRiders(orderId: string) {
  const [list, order] = await Promise.all([
    suggestRiders(orderId),
    prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { branch: { include: { restaurant: true } }, customer: { select: { isTestAccount: true } } } }),
  ]);
  const checks = await Promise.all(list.map((r) => checkRiderEligibility(r.riderId, order, { requireOnline: true, ignoreFleetFallbackWindow: true })));
  return list.filter((_, i) => checks[i].ok);
}
