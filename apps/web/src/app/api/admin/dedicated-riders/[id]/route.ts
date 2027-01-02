/**
 * DELETE /api/admin/dedicated-riders/[id]
 *
 * Un-dedicates a rider from this restaurant — sets riderType back to FLEET
 * and clears dedicatedRestaurantId. The rider returns to the platform-wide
 * pool and is told. Tenant-gated: 404 if the rider isn't dedicated to THIS
 * restaurant. Refused while the rider holds the restaurant's cash: a fleet
 * rider's cash counts as Flavrly's.
 */
import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { endDedicated } from '@/server/dedicated-request';
import { hasRestaurantCash } from '@/server/rider-cod';
import { requireRestaurant } from '@/server/tenancy';
import { requireRestaurantAdminApi } from '@/server/api-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireRestaurantAdminApi();
  if (gate instanceof Response) return gate;
  const restaurant = await requireRestaurant();
  const { id } = await params;

  // Tenant gate: the rider must currently be dedicated to this restaurant.
  const profile = await prisma.riderProfile.findFirst({
    where: { id, riderType: 'DEDICATED', dedicatedRestaurantId: restaurant.id },
    select: { id: true }
  });
  if (!profile) return Response.json({ error: 'Rider not found', reason: 'not_found' }, { status: 404 });

  if (await hasRestaurantCash(prisma, id)) {
    return Response.json(
      { error: 'This rider still has cash from your orders, or is delivering a cash order now. Take the cash, then ask Flavrly support to clear it. After that you can remove the rider.', reason: 'cash_open' },
      { status: 409 }
    );
  }
  if (!(await endDedicated(id, restaurant))) return Response.json({ error: 'Rider not found', reason: 'not_found' }, { status: 404 });

  return Response.json({ ok: true });
}
