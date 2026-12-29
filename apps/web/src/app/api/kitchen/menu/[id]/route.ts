/**
 * PATCH /api/kitchen/menu/[id] — { isAvailable }. The one menu change kitchen
 * staff may make: mark a dish sold out, or back on sale. Everything else stays
 * with /api/admin/menu (admins only).
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { auth } from '@/server/auth';
import { accessibleOrderScope } from '@/server/tenancy';
import { novaryqItemLock } from '@/server/novaryq/menu-master';
import { sendMenuToggleAlert } from '@/server/alerts';
import { parseOrJsonError } from '@/server/zod-helpers';
import { log } from '@/server/log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ isAvailable: z.boolean() }).strict();

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const scope = await accessibleOrderScope(); // null unless ADMIN or KITCHEN of a restaurant
  if (!session?.user || !scope) return Response.json({ error: 'Sign in with a kitchen login.', code: 'auth/unauthenticated' }, { status: 401 });
  const body = parseOrJsonError(Body, await req.json().catch(() => null));
  if (body instanceof Response) return body;
  const { id } = await params;
  const item = await prisma.menuItem.findFirst({
    where: { id, branchId: { in: scope.branchIds } },
    select: { name: true, isAvailable: true, branch: { select: { name: true, restaurant: { select: { id: true, name: true } } } } },
  });
  if (!item) return Response.json({ error: 'Dish not found.' }, { status: 404 });
  const { restaurant } = item.branch;
  const lock = await novaryqItemLock(restaurant.id, [id], body);
  if (lock) return lock;
  if (item.isAvailable === body.isAvailable) return Response.json({ id, isAvailable: item.isAvailable });

  await prisma.menuItem.update({ where: { id }, data: { isAvailable: body.isAvailable } });
  sendMenuToggleAlert({
    restaurantId: restaurant.id,
    kind: 'item',
    entityType: 'MenuItem',
    entityId: id,
    entityName: item.name,
    restaurantName: restaurant.name,
    branchName: item.branch.name,
    actorName: session.user.name ?? session.user.email ?? null,
    actorEmail: session.user.email ?? null,
    actorRole: session.user.role,
    oldStatus: item.isAvailable ? 'Enabled' : 'Disabled',
    newStatus: body.isAvailable ? 'Enabled' : 'Disabled',
    reason: 'Changed from the kitchen screen',
    timestamp: new Date(),
    detailUrl: `${process.env.NEXTAUTH_URL ?? ''}/admin/menu#item-${id}`,
  }).catch((e) => log.error({ err: (e as Error).message, id }, 'sendMenuToggleAlert(kitchen) failed'));
  return Response.json({ id, isAvailable: body.isAvailable });
}
