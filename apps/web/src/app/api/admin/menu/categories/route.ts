import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { requireRestaurantAdminApi } from '@/server/api-auth';
import { nameKey } from '@/lib/menu-names';
import { uniqueSlug } from '@/server/menu-io';
import { parseOrJsonError } from '@/server/zod-helpers';
import { branchOwned, callerRestaurantId, notFound } from '../_tenant';
import { changed } from '@/server/changes';

const Body = z.object({ branchId: z.string(), name: z.string().trim().min(1).max(120), sortOrder: z.number().optional() });

export async function POST(req: NextRequest) {
  const gate = await requireRestaurantAdminApi();
  if (gate instanceof Response) return gate;
  const parsed = parseOrJsonError(Body, await req.json().catch(() => null));
  if (parsed instanceof Response) return parsed;
  const data = parsed;
  // Tenancy: only create categories in one of the caller's branches.
  const restaurantId = await callerRestaurantId();
  if (restaurantId instanceof Response) return restaurantId;
  if (!(await branchOwned(data.branchId, restaurantId))) return notFound('Branch');
  const existing = await prisma.category.findMany({ where: { branchId: data.branchId }, select: { name: true, slug: true } });
  const taken = () => Response.json({ error: `There is already a category called ${data.name}.`, reason: 'name_taken' }, { status: 409 });
  if (existing.some((c) => nameKey(c.name) === nameKey(data.name))) return taken();
  try {
    const made = await prisma.category.create({ data: { ...data, slug: uniqueSlug(data.name, new Set(existing.map((c) => c.slug))) } });
    changed('menu', { restaurantId });
    return Response.json(made);
  } catch (e) {
    if ((e as { code?: string })?.code === 'P2002') return taken(); // added twice at the same moment
    throw e;
  }
}
