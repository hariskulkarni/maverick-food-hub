/**
 * C12 — tenant scoping for the admin order routes.
 *
 * Every admin order route was gated by role only (requireAnyAdminApi), with no
 * check that the target order belongs to the caller's restaurant, so a KITCHEN
 * or ADMIN at restaurant A could act on / read any other tenant's order by id.
 *
 * The order boards list every restaurant an account manages, so access is decided
 * by the ORDER's restaurant, never by the one picked in the account switcher:
 * the caller must have access to that restaurant, and `role` is their role there.
 * SUPER_ADMIN legitimately spans all tenants (scopeRestaurantId = null).
 */
import { prisma } from '@/server/db';
import { requireAnyAdminApi, forbidden, unauthenticated } from '@/server/api-auth';
import { auth } from '@/server/auth';
import { accessibleSet } from '@/server/tenancy';
import { Role } from '@prisma/client';
import type { Session } from 'next-auth';
import { notApproved } from '@/lib/onboarding/approval';

type Guard<T> = T | { error: Response };

export interface OrderAdminScope {
  session: Session;
  /** null = SUPER_ADMIN, unrestricted. Otherwise the order's restaurant id, which the caller may operate. */
  scopeRestaurantId: string | null;
  /** The caller's role in the order's restaurant. */
  role: Role;
}

const notFound = () => ({ error: Response.json({ error: 'Order not found.', reason: 'not_found' }, { status: 404 }) });

/** A prisma `where` for an order, constrained to the caller's tenant (or not, for super-admin). */
export function orderScopeWhere(id: string, scopeRestaurantId: string | null) {
  return scopeRestaurantId ? { id, branch: { restaurantId: scopeRestaurantId } } : { id };
}

async function orderAccess(orderId: string, userId: string) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { branchId: true, branch: { select: { restaurantId: true } } } });
  const access = order && (await accessibleSet(userId)).get(order.branch.restaurantId);
  return access && (access.branchIds?.includes(order.branchId) ?? true) ? access : null;
}

/** Confirm `orderId` is visible to the caller; returns the scope or a 404. */
export async function requireOwnedOrder(orderId: string): Promise<Guard<OrderAdminScope>> {
  const gate = await requireAnyAdminApi();
  if (gate instanceof Response) return { error: gate };
  if (gate.user.role === Role.SUPER_ADMIN) {
    const order = await prisma.order.findUnique({ where: { id: orderId }, select: { id: true } });
    return order ? { session: gate, scopeRestaurantId: null, role: Role.SUPER_ADMIN } : notFound();
  }
  const access = await orderAccess(orderId, gate.user.id);
  return access ? { session: gate, scopeRestaurantId: access.restaurant.id, role: access.role } : notFound();
}

/**
 * Ownership check for the ADMIN-only order routes (rider assignment, free gift).
 * The caller must be an ADMIN of the order's restaurant (no KITCHEN, no SUPER_ADMIN).
 */
export async function requireOwnedOrderForAdmin(orderId: string): Promise<Guard<{ session: Session; restaurantId: string }>> {
  const session = await auth();
  if (!session?.user) return { error: unauthenticated() };
  if (session.user.role !== Role.ADMIN && session.user.role !== Role.KITCHEN) {
    return { error: forbidden('Only a restaurant admin can do that.') };
  }
  const access = await orderAccess(orderId, session.user.id);
  if (!access) return notFound();
  if (access.role !== Role.ADMIN) return { error: forbidden('Only a restaurant admin can do that.') };
  if (notApproved(access.restaurant)) {
    return { error: forbidden('Your restaurant is not approved yet. You can use this once Flavrly has approved it.') };
  }
  return { session, restaurantId: access.restaurant.id };
}
