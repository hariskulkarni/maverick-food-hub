import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { PLATFORM_RESTAURANT_ID } from '@/server/2fa';
import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { requestMeta } from '@/server/http/client-ip';
import { revalidateRestaurantSurfaces } from '@/server/revalidate';

/**
 * POST /api/platform/restaurants/[id]/restore — un-archive. Clears deletedAt.
 * Stays SUSPENDED so the super-admin reviews it, then clicks Reactivate to go
 * live again. Archiving freed the web address; it comes back unless another
 * restaurant took it meanwhile (`addressTaken` then names it).
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { id } = await params;
  const before = await prisma.restaurant.findUnique({ where: { id }, select: { slug: true } });
  if (!before || id === PLATFORM_RESTAURANT_ID) return new Response('Not found', { status: 404 });
  const oldSlug = before.slug.replace(/--del-[0-9a-z]+$/, '');
  const taken = oldSlug !== before.slug && (await prisma.restaurant.count({ where: { slug: oldSlug } })) > 0;
  const r = await prisma.restaurant.update({ where: { id }, data: { deletedAt: null, ...(taken ? {} : { slug: oldSlug }) } });
  await audit('restaurant.restore', {
    actorId: gate.user.id,
    actorRole: gate.user.role,
    restaurantId: id,
    entityType: 'Restaurant',
    entityId: id,
    ...requestMeta(req.headers),
  });
  revalidateRestaurantSurfaces(before.slug, r.slug);
  return Response.json({ ok: true, restaurant: { id: r.id, status: r.status, slug: r.slug }, addressTaken: taken ? oldSlug : null });
}
