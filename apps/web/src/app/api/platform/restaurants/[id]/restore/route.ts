import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { requestMeta } from '@/server/http/client-ip';
import { revalidateRestaurantSurfaces } from '@/server/revalidate';

/**
 * POST /api/platform/restaurants/[id]/restore — un-archive. Clears deletedAt.
 * Stays SUSPENDED so the super-admin reviews it, then clicks Reactivate to go
 * live again. (The slug stays its freed form; rename via Identity if reusing.)
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { id } = await params;
  const r = await prisma.restaurant.update({ where: { id }, data: { deletedAt: null } });
  await audit('restaurant.restore', {
    actorId: gate.user.id,
    actorRole: gate.user.role,
    restaurantId: id,
    entityType: 'Restaurant',
    entityId: id,
    ...requestMeta(req.headers),
  });
  revalidateRestaurantSurfaces(r.slug);
  return Response.json({ ok: true, restaurant: { id: r.id, status: r.status } });
}
