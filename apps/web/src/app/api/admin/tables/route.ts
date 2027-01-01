/**
 *   GET  /api/admin/tables  — list this branch's tables (sortOrder, then name)
 *   POST /api/admin/tables  — create a table for this branch
 *
 * Scoped to the signed-in admin's primary branch. ADMIN only. zod validation.
 */
import { NextRequest } from 'next/server';
import { parseOrJsonError } from '@/server/zod-helpers';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { requireRestaurantAdminApi } from '@/server/api-auth';
import { primaryBranchForCurrentRestaurant, serializeTable, tableCapacity, tableNameTaken } from './_helpers';

export const dynamic = 'force-dynamic';

const CreateBody = z.object({
  name: z.string().trim().min(1, 'Type a name for the table.').max(60),
  capacity: tableCapacity,
  sortOrder: z.number().int().min(0).max(9999).optional(),
  isActive: z.boolean().optional()
});

export async function GET() {
  const gate = await requireRestaurantAdminApi();
  if (gate instanceof Response) return gate;
  const { branch } = await primaryBranchForCurrentRestaurant();

  const tables = await prisma.restaurantTable.findMany({
    where: { branchId: branch.id },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }]
  });
  return Response.json({ branchId: branch.id, tables: serializeTable(tables) });
}

export async function POST(req: NextRequest) {
  const gate = await requireRestaurantAdminApi();
  if (gate instanceof Response) return gate;
  const { branch } = await primaryBranchForCurrentRestaurant();

  const data = parseOrJsonError(CreateBody, await req.json().catch(() => null));
  if (data instanceof Response) return data;
  const taken = await tableNameTaken(branch.id, data.name);
  if (taken) return taken;

  const created = await prisma.restaurantTable.create({
    data: {
      branchId: branch.id,
      name: data.name,
      capacity: data.capacity,
      sortOrder: data.sortOrder ?? 0,
      isActive: data.isActive ?? true
    }
  });
  return Response.json(serializeTable(created));
}
