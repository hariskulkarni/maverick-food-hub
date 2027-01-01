/**
 *   GET  /api/admin/tables  — list the tables of all branches (branch, sortOrder, name)
 *   POST /api/admin/tables  — create a table in a branch; without branchId, in the oldest one
 *
 * Scoped to the signed-in admin's restaurant. ADMIN only. zod validation.
 */
import { NextRequest } from 'next/server';
import { parseOrJsonError } from '@/server/zod-helpers';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { requireRestaurantAdminApi } from '@/server/api-auth';
import { requireRestaurant } from '@/server/tenancy';
import { serializeTable, tableCapacity, tableNameTaken } from './_helpers';

export const dynamic = 'force-dynamic';

const CreateBody = z.object({
  branchId: z.string().min(1).optional(),
  name: z.string().trim().min(1, 'Type a name for the table.').max(60),
  capacity: tableCapacity,
  sortOrder: z.number().int().min(0).max(9999).optional(),
  isActive: z.boolean().optional()
});

export async function GET() {
  const gate = await requireRestaurantAdminApi();
  if (gate instanceof Response) return gate;
  const restaurant = await requireRestaurant();

  const tables = await prisma.restaurantTable.findMany({
    where: { branch: { restaurantId: restaurant.id } },
    orderBy: [{ branch: { createdAt: 'asc' } }, { sortOrder: 'asc' }, { name: 'asc' }]
  });
  return Response.json({ tables: serializeTable(tables) });
}

export async function POST(req: NextRequest) {
  const gate = await requireRestaurantAdminApi();
  if (gate instanceof Response) return gate;
  const restaurant = await requireRestaurant();

  const data = parseOrJsonError(CreateBody, await req.json().catch(() => null));
  if (data instanceof Response) return data;
  const branch = await prisma.branch.findFirst({ where: { restaurantId: restaurant.id, ...(data.branchId ? { id: data.branchId } : {}) }, orderBy: { createdAt: 'asc' }, select: { id: true } });
  if (!branch) return Response.json({ error: 'Branch not found.', reason: 'not_found' }, { status: 404 });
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
