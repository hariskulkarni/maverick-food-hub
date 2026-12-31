import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { requireRestaurantAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { menuAction } from '@/server/menu-history';
import { uniqueSlug } from '@/server/menu-io';
import { parseOrJsonError } from '@/server/zod-helpers';
import { branchOwned, callerRestaurantId, categoryInBranch, notFound } from '../../_tenant';

const Body = z.object({
  branchId: z.string().min(1),
  categoryId: z.string().min(1),
  items: z.array(z.object({
    name: z.string().trim().min(1).max(120),
    price: z.number().nonnegative().max(99_999_999.99), // Decimal(10,2)
    isVeg: z.boolean(),
    description: z.string().trim().max(500).optional().nullable()
  }).strict()).min(1).max(100)
}).strict();

const key = (name: string) => name.trim().toLowerCase();

/** POST /api/admin/menu/items/bulk-add — add several dishes to one category; all of them or none. */
export async function POST(req: NextRequest) {
  const gate = await requireRestaurantAdminApi();
  if (gate instanceof Response) return gate;
  const parsed = parseOrJsonError(Body, await req.json().catch(() => null));
  if (parsed instanceof Response) return parsed;
  const { branchId, categoryId, items } = parsed;
  const restaurantId = await callerRestaurantId();
  if (restaurantId instanceof Response) return restaurantId;
  if (!(await branchOwned(branchId, restaurantId))) return notFound('Branch');
  if (!(await categoryInBranch(categoryId, branchId))) return notFound('Category');

  const existing = await prisma.menuItem.findMany({
    where: { branchId },
    select: { name: true, slug: true, categoryId: true, sortOrder: true }
  });
  const seen = new Set(existing.map((i) => key(i.name)));
  const duplicates = new Map<string, string>();
  for (const { name } of items) {
    if (seen.has(key(name))) duplicates.set(key(name), name);
    seen.add(key(name));
  }
  if (duplicates.size > 0) {
    const names = [...duplicates.values()];
    return Response.json(
      { error: `Already on the menu or listed twice: ${names.join(', ')}. Nothing was added.`, duplicates: names },
      { status: 409 }
    );
  }

  const slugs = new Set(existing.map((i) => i.slug));
  const lastSort = existing.reduce((m, i) => (i.categoryId === categoryId ? Math.max(m, i.sortOrder) : m), 0);
  let count: number;
  try {
    ({ count } = await menuAction({
      branchIds: [branchId], action: 'add', actorId: gate.user.id, summary: `Added ${items.length} ${items.length === 1 ? 'dish' : 'dishes'}`
    }, (tx) => tx.menuItem.createMany({
      data: items.map((i, n) => ({
        branchId,
        categoryId,
        name: i.name,
        slug: uniqueSlug(i.name, slugs),
        description: i.description || null,
        price: i.price,
        isVeg: i.isVeg,
        sortOrder: lastSort + 1 + n
      }))
    })));
  } catch (e) {
    // @@unique([branchId, slug]): someone added a dish between our read and this write.
    if ((e as { code?: string })?.code === 'P2002') {
      return Response.json(
        { error: 'The menu changed while you were saving. Nothing was added. Refresh and try again.', duplicates: [] },
        { status: 409 }
      );
    }
    throw e;
  }

  await audit('menu.bulk_add', {
    actorId: gate.user.id,
    restaurantId,
    after: { count, branchId, categoryId, names: items.map((i) => i.name) }
  });
  return Response.json({ count });
}
