/** A rider's live orders as stops on the map. */
import type { Prisma } from '@prisma/client';
import { prisma } from '@/server/db';
import type { Job } from './plan';

const select = {
  id: true,
  status: true,
  order: {
    select: {
      code: true,
      address: { select: { line1: true, city: true, latitude: true, longitude: true } },
      branch: { select: { name: true, latitude: true, longitude: true, restaurant: { select: { name: true } } } }
    }
  }
} satisfies Prisma.RiderAssignmentSelect;

/** `pickedUp` comes from the assignment, as in the rider app: a batch order is OUT_FOR_DELIVERY before the rider has the food. */
function toJob({ id, status, order }: Prisma.RiderAssignmentGetPayload<{ select: typeof select }>): Job {
  const point = (p: { latitude: number | null; longitude: number | null } | null) =>
    p?.latitude != null && p.longitude != null ? { lat: p.latitude, lng: p.longitude } : null;
  const branch = point(order.branch);
  const door = point(order.address);
  const pickedUp = status === 'PICKED_UP';
  const names = [order.branch.restaurant.name, order.branch.name].filter((n, i, all) => n && all.indexOf(n) === i);
  return {
    assignmentId: id,
    orderNumber: order.code,
    pickup: !pickedUp && branch ? { ...branch, label: names.join(', ') } : null,
    // Without a place to collect from, a drop on its own would look like the next stop.
    drop: door && (pickedUp || branch) ? { ...door, label: [order.address!.line1, order.address!.city].filter(Boolean).join(', ') } : null
  };
}

/** The orders this rider has said yes to and not finished. `alsoId`: one more, still waiting for the rider's answer. */
export async function riderJobs(riderId: string, alsoId?: string): Promise<Job[]> {
  const rows = await prisma.riderAssignment.findMany({
    where: { riderId, OR: [{ status: { in: ['ACCEPTED', 'PICKED_UP'] } }, ...(alsoId ? [{ id: alsoId, status: 'PENDING' as const }] : [])] },
    select,
    orderBy: { assignedAt: 'asc' }
  });
  return rows.map(toJob);
}

/** One live assignment of this rider, or null: somebody else's looks the same as one that does not exist. */
export async function riderJob(riderId: string, assignmentId: string): Promise<Job | null> {
  const row = await prisma.riderAssignment.findFirst({
    where: { id: assignmentId, riderId, status: { in: ['PENDING', 'ACCEPTED', 'PICKED_UP'] } },
    select
  });
  return row && toJob(row);
}
