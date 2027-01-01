/**
 * Shared helpers for the restaurant-admin table-management API routes.
 * (route.ts files may only export HTTP handlers, so anything reusable lives here.)
 */
import { z } from 'zod';
import { prisma } from '@/server/db';
import { requireRestaurant } from '@/server/tenancy';

/** The admin's primary (oldest) branch. Tables are scoped to this branch. */
export async function primaryBranchForCurrentRestaurant() {
  const restaurant = await requireRestaurant();
  const branch = await prisma.branch.findFirstOrThrow({
    where: { restaurantId: restaurant.id },
    orderBy: { createdAt: 'asc' }
  });
  return { restaurant, branch };
}

export function serializeTable<T>(t: T): any {
  return JSON.parse(JSON.stringify(t));
}

export const tableCapacity = z.number().int().min(1, 'A table needs at least 1 seat.').max(100, 'A table can have at most 100 seats.');

/** 409 when another table of the branch, also a switched-off one, has this name. */
export async function tableNameTaken(branchId: string, name: string, exceptId?: string): Promise<Response | null> {
  const other = await prisma.restaurantTable.findFirst({
    where: { branchId, name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true },
  });
  return other ? Response.json({ error: 'This branch already has a table with that name.' }, { status: 409 }) : null;
}
