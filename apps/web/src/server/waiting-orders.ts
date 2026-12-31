/** Accepted delivery orders that no rider has yet, oldest first, for the live map. No customer details: the map needs none. */
import { prisma } from './db';
import type { WaitingOrder } from '@/lib/live-fleet';

/** `branchIds` limits it to those branches; leave it out only for platform staff. */
export async function loadWaitingOrders(branchIds?: string[]): Promise<WaitingOrder[]> {
  const rows = await prisma.order.findMany({
    where: {
      fulfillmentType: 'DELIVERY',
      status: { in: ['ACCEPTED', 'PREPARING', 'READY'] },
      ...(branchIds ? { branchId: { in: branchIds } } : {}),
      OR: [{ assignment: null }, { assignment: { status: { in: ['CANCELLED', 'REJECTED'] } } }],
    },
    orderBy: { placedAt: 'asc' },
    take: 50,
    select: {
      id: true,
      code: true,
      branch: { select: { name: true, latitude: true, longitude: true } },
      address: { select: { latitude: true, longitude: true } },
    },
  });
  const point = (p: { latitude: number | null; longitude: number | null } | null) =>
    p?.latitude != null && p.longitude != null ? { lat: Number(p.latitude), lng: Number(p.longitude) } : null;
  return rows.map((o) => ({ id: o.id, code: o.code, branchName: o.branch.name, pickup: point(o.branch), drop: point(o.address) }));
}
