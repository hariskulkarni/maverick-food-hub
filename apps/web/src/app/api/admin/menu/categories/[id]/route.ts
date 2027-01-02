import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { requireRestaurantAdminApi } from '@/server/api-auth';
import { menuAction } from '@/server/menu-history';
import { novaryqCategoryLock } from '@/server/novaryq/menu-master';
import { currentRestaurant } from '@/server/tenancy';
import { imageRef, parseOrJsonError } from '@/server/zod-helpers';
import { notFound } from '../../_tenant';
import { changed } from '@/server/changes';

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const gate = await requireRestaurantAdminApi();
  if (gate instanceof Response) return gate;
  // C12: the category must belong to a branch of the caller's restaurant. A
  // scoped deleteMany fails closed — a cross-tenant id simply matches nothing.
  const restaurant = await currentRestaurant();
  if (!restaurant) return Response.json({ error: 'No restaurant for this user.', reason: 'no_restaurant' }, { status: 404 });
  try {
    const mine = { id, branch: { restaurantId: restaurant.id } };
    const category = await prisma.category.findFirst({ where: mine, select: { name: true, branchId: true } });
    if (!category) return notFound('Category');
    await menuAction(
      { branchIds: [category.branchId], action: 'delete', actorId: gate.user.id, summary: `Deleted the category ${category.name}` },
      (tx) => tx.category.deleteMany({ where: mine }),
    );
    changed('menu', { restaurantId: restaurant.id });
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json(
      { error: 'Category still has items or is referenced elsewhere. Move its dishes to another category first.', reason: 'in_use' },
      { status: 409 }
    );
  }
}

const Patch = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  imageUrl: z.union([z.literal('').transform(() => null), z.null(), imageRef.pipe(z.string())]).optional(),
}).strict().refine((p) => Object.keys(p).length > 0, { message: 'Nothing to change' });

/** PATCH /api/admin/menu/categories/[id] : name and photo. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const gate = await requireRestaurantAdminApi();
  if (gate instanceof Response) return gate;
  const patch = parseOrJsonError(Patch, await req.json().catch(() => null));
  if (patch instanceof Response) return patch;
  const restaurant = await currentRestaurant();
  const category = restaurant && (await prisma.category.findFirst({ where: { id, branch: { restaurantId: restaurant.id } }, select: { name: true, branchId: true } }));
  if (!category) return notFound('Category');
  if (patch.name !== undefined && patch.name !== category.name) {
    const lock = await novaryqCategoryLock(restaurant.id, [id]);
    if (lock) return lock;
    const taken = await prisma.category.findFirst({ where: { branchId: category.branchId, id: { not: id }, name: { equals: patch.name, mode: 'insensitive' } }, select: { id: true } });
    if (taken) return Response.json({ error: `There is already a category called ${patch.name}. To put them together, use Merge.`, reason: 'name_taken' }, { status: 409 });
  }
  await menuAction(
    { branchIds: [category.branchId], action: 'category', actorId: gate.user.id, summary: `Changed the category ${category.name}` },
    (tx) => tx.category.update({ where: { id }, data: patch }),
  );
  changed('menu', { restaurantId: restaurant!.id });
  return Response.json({ ok: true });
}
