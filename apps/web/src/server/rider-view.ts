import { Role, type Prisma } from '@prisma/client';
import { auth } from '@/server/auth';
import { forbidden, unauthenticated } from '@/server/api-auth';
import { prisma } from '@/server/db';
import { can } from '@/server/permissions';
import { accessibleSet } from '@/server/tenancy';
import { isLiveAssignment } from '@/lib/live-fleet';
import { notApproved } from '@/lib/onboarding/approval';

/** What the live map's rider panel shows. Never the whole order row: it holds the hand-over codes. */
const VIEW = {
  id: true,
  status: true,
  orderId: true,
  assignedAt: true,
  acceptedAt: true,
  order: {
    select: {
      id: true,
      code: true,
      status: true,
      customer: { select: { id: true, name: true, phone: true } },
      address: { select: { id: true, line1: true, line2: true, city: true, latitude: true, longitude: true } },
      branch: {
        select: {
          id: true, name: true, latitude: true, longitude: true, line1: true, city: true,
          restaurant: { select: { id: true, name: true } }
        }
      }
    }
  },
  rider: { select: { id: true, vehicleType: true, vehicleNumber: true, user: { select: { name: true, phone: true } } } }
} satisfies Prisma.RiderAssignmentSelect;

export type OwnAssignment = Prisma.RiderAssignmentGetPayload<{ select: typeof VIEW }>;

/**
 * Who may look at one rider on the live map. Platform staff (ops:read) may look at anyone: `own` is null.
 * A restaurant ADMIN may only while the rider has a live job for a restaurant they are ADMIN of, and `own`
 * is that job. A rider who is not theirs answers exactly like one who does not exist.
 */
export async function riderViewer(riderId: string): Promise<{ own: OwnAssignment | null; userId: string; role: Role } | Response> {
  const session = await auth();
  if (!session?.user) return unauthenticated();
  const role = session.user.role;
  const who = { userId: session.user.id, role };
  if (can(role, 'ops:read')) return { own: null, ...who };
  if (role !== Role.ADMIN && role !== Role.KITCHEN) return forbidden();

  // The role that counts is the one held in each restaurant, not the account's own.
  const restaurantIds = [...(await accessibleSet(session.user.id)).values()]
    .filter((e) => e.role === Role.ADMIN && !notApproved(e.restaurant))
    .map((e) => e.restaurant.id);
  if (restaurantIds.length === 0) return forbidden('Only a restaurant admin can do that.');

  const jobs = await prisma.riderAssignment.findMany({
    where: {
      riderId,
      status: { in: ['PENDING', 'ACCEPTED', 'PICKED_UP'] },
      order: { branch: { restaurantId: { in: restaurantIds } } }
    },
    // Furthest along first, then newest: the same job the map colours the rider by.
    orderBy: [{ status: 'desc' }, { assignedAt: 'desc' }],
    select: VIEW
  });
  const own = jobs.find(isLiveAssignment);
  return own ? { own, ...who } : Response.json({ error: 'Rider not found.', reason: 'not_found' }, { status: 404 });
}
