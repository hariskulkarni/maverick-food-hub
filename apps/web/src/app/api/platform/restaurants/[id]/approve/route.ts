import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { PLATFORM_RESTAURANT_ID } from '@/server/2fa';
import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { auth } from '@/server/auth';
import { revalidateRestaurantSurfaces } from '@/server/revalidate';
import { clientIp } from '@/server/http/client-ip';
import { restaurantFssaiBlocker } from '@/server/food-license';
import { notifyOwnerOfDecision } from '@/server/onboarding-notify';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const session = await auth();
  const { id } = await params;
  const before = await prisma.restaurant.findUnique({ where: { id }, select: { status: true, approvedAt: true, branches: { select: { name: true, isActive: true, fssaiLicenseNumber: true, fssaiExpiresOn: true } }, _count: { select: { children: true } } } });
  if (!before || id === PLATFORM_RESTAURANT_ID) return new Response('Restaurant not found', { status: 404 });
  const blocker = restaurantFssaiBlocker(before.branches, before._count.children > 0);
  if (blocker) {
    return Response.json({ error: `${blocker}. A valid, unexpired FSSAI licence is needed before this restaurant can go live. Add it under Branches.`, reason: 'fssai' }, { status: 422 });
  }
  const r = await prisma.restaurant.update({
    where: { id },
    data: { status: 'ACTIVE', approvedAt: new Date(), rejectedReason: null }
  });
  await audit('restaurant.approve', {
    actorId: session?.user?.id,
    actorRole: session?.user?.role,
    restaurantId: id,
    entityId: id,
    before: { status: before.status, approvedAt: before.approvedAt },
    after: { status: r.status, approvedAt: r.approvedAt },
    ipAddress: clientIp(req.headers)
  });
  revalidateRestaurantSurfaces(r.slug);
  // Reactivating a suspended restaurant is not an application decision.
  const ownerNotice = before.status === 'PENDING' || before.status === 'REJECTED' ? await notifyOwnerOfDecision(id, 'approved') : null;
  return Response.json({ ...r, ownerNotice });
}
