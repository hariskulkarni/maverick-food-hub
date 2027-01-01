/**
 *   PATCH  /api/admin/tables/[id] — edit a table (name, capacity, sortOrder, isActive)
 *   DELETE /api/admin/tables/[id] — soft-delete (sets isActive = false)
 *
 * The table must belong to the signed-in admin's restaurant. ADMIN only.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { requireRestaurantAdminApi } from '@/server/api-auth';
import { requireRestaurant } from '@/server/tenancy';
import { serializeTable, tableCapacity, tableNameTaken } from '../_helpers';
import { parseOrJsonError } from '@/server/zod-helpers';

export const dynamic = 'force-dynamic';

const PatchBody = z.object({
  name: z.string().trim().min(1, 'Type a name for the table.').max(60).optional(),
  capacity: tableCapacity.optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
  isActive: z.boolean().optional()
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireRestaurantAdminApi();
  if (gate instanceof Response) return gate;
  const restaurant = await requireRestaurant();
  const { id } = await params;

  const existing = await prisma.restaurantTable.findFirst({ where: { id, branch: { restaurantId: restaurant.id } } });
  if (!existing) return Response.json({ error: 'Table not found', reason: 'not_found' }, { status: 404 });

  const data = parseOrJsonError(PatchBody, await req.json().catch(() => null));
  if (data instanceof Response) return data;
  if (data.name !== undefined && data.name !== existing.name) {
    const taken = await tableNameTaken(existing.branchId, data.name, id);
    if (taken) return taken;
  }
  const patch: any = {};
  if (data.name !== undefined) patch.name = data.name;
  if (data.capacity !== undefined) patch.capacity = data.capacity;
  if (data.sortOrder !== undefined) patch.sortOrder = data.sortOrder;
  if (data.isActive !== undefined) patch.isActive = data.isActive;

  const updated = await prisma.restaurantTable.update({ where: { id }, data: patch });
  return Response.json(serializeTable(updated));
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireRestaurantAdminApi();
  if (gate instanceof Response) return gate;
  const restaurant = await requireRestaurant();
  const { id } = await params;

  const existing = await prisma.restaurantTable.findFirst({ where: { id, branch: { restaurantId: restaurant.id } } });
  if (!existing) return Response.json({ error: 'Table not found', reason: 'not_found' }, { status: 404 });

  // Soft-delete: tables are referenced by reservations (FK Restrict), so we
  // deactivate rather than hard-delete.
  const updated = await prisma.restaurantTable.update({ where: { id }, data: { isActive: false } });
  return Response.json(serializeTable(updated));
}
