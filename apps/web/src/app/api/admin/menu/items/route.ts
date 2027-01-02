import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { requireRestaurantAdminApi } from '@/server/api-auth';
import { nameKey } from '@/lib/menu-names';
import { uniqueSlug } from '@/server/menu-io';
import { imageRef, parseOrJsonError, priceField } from '@/server/zod-helpers';
import { branchOwned, callerRestaurantId, categoryInBranch, notFound } from '../_tenant';
import { changed } from '@/server/changes';

const Body = z.object({
  branchId: z.string(),
  categoryId: z.string(),
  name: z.string().trim().min(1),
  description: z.string().optional().nullable(),
  price: priceField,
  isVeg: z.boolean(),
  spicyLevel: z.number().int().min(0).max(3).optional(),
  prepTimeMin: z.number().int().min(1).max(180).optional(),
  imageUrl: imageRef.optional().nullable(),
  isAvailable: z.boolean().optional(),
  isPopular: z.boolean().optional(),
  isRecommended: z.boolean().optional()
});

export async function POST(req: NextRequest) {
  const gate = await requireRestaurantAdminApi();
  if (gate instanceof Response) return gate;
  const parsed = parseOrJsonError(Body, await req.json().catch(() => null));
  if (parsed instanceof Response) return parsed;
  const data = parsed;
  // Tenancy: the branch must be one of the caller's, and the category must sit
  // in that branch — never trust body ids.
  const restaurantId = await callerRestaurantId();
  if (restaurantId instanceof Response) return restaurantId;
  if (!(await branchOwned(data.branchId, restaurantId))) return notFound('Branch');
  if (!(await categoryInBranch(data.categoryId, data.branchId))) return notFound('Category');
  const taken = () => Response.json(
    { error: `A dish named "${data.name}" already exists in this branch. Edit that one or use a different name.` },
    { status: 409 }
  );
  const existing = await prisma.menuItem.findMany({ where: { branchId: data.branchId }, select: { name: true, slug: true } });
  if (existing.some((i) => nameKey(i.name) === nameKey(data.name))) return taken();
  // Made here and not from the name alone: a Telugu name has no Latin letters to make a slug of.
  const slug = uniqueSlug(data.name, new Set(existing.map((i) => i.slug)));
  try {
    const item = await prisma.menuItem.create({ data: { ...data, slug, price: data.price as any } });
    changed('menu', { restaurantId });
    return Response.json(item);
  } catch (e) {
    // @@unique([branchId, slug]): the same dish was added twice at the same moment.
    if ((e as { code?: string })?.code === 'P2002') return taken();
    throw e;
  }
}
