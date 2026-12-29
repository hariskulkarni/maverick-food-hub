/**
 *   GET  /api/admin/freebies  — list this branch's freebie rules (sortOrder, then threshold)
 *   POST /api/admin/freebies  — create a freebie rule for this branch
 *
 * Scoped to the signed-in admin's primary branch. ADMIN only. zod validation.
 * The gift item (menuItemId) must belong to this branch.
 */
import { NextRequest } from 'next/server';
import { parseJsonBody } from '@/server/http/validate';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { requireRestaurantAdminApi } from '@/server/api-auth';
import { primaryBranchForCurrentRestaurant, menuItemInBranch, serializeFreebieRule } from './_helpers';

export const dynamic = 'force-dynamic';

const CreateBody = z.object({
  name: z.string().min(1).max(80),
  menuItemId: z.string().min(1),
  minOrderAmount: z.number().min(0).max(1_000_000),
  stock: z.number().int().min(0).max(1_000_000),
  sortOrder: z.number().int().min(0).max(9999).optional(),
  isActive: z.boolean().optional()
});

export async function GET() {
  const gate = await requireRestaurantAdminApi();
  if (gate instanceof Response) return gate;
  const { branch } = await primaryBranchForCurrentRestaurant();

  const rules = await prisma.freebieRule.findMany({
    where: { branchId: branch.id },
    include: { menuItem: { select: { name: true } } },
    orderBy: [{ sortOrder: 'asc' }, { minOrderAmount: 'asc' }]
  });
  return Response.json({ branchId: branch.id, rules: rules.map(serializeFreebieRule) });
}

export async function POST(req: NextRequest) {
  const gate = await requireRestaurantAdminApi();
  if (gate instanceof Response) return gate;
  const { branch } = await primaryBranchForCurrentRestaurant();

  const input = await parseJsonBody(req, CreateBody);
  if (!input.ok) return input.response;
  const data = input.data;

  if (!(await menuItemInBranch(data.menuItemId, branch.id))) {
    return Response.json({ error: 'Gift item does not belong to this branch', reason: 'item_not_in_branch' }, { status: 400 });
  }

  const created = await prisma.freebieRule.create({
    data: {
      branchId: branch.id,
      menuItemId: data.menuItemId,
      name: data.name,
      minOrderAmount: data.minOrderAmount,
      stock: data.stock,
      sortOrder: data.sortOrder ?? 0,
      isActive: data.isActive ?? true
    },
    include: { menuItem: { select: { name: true } } }
  });
  return Response.json(serializeFreebieRule(created));
}
