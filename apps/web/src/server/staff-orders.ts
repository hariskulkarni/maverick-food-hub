/**
 * Shared shapes for staff (admin/kitchen) order surfaces.
 *
 * P2-13: never ship full User rows (passwordHash, totpSecret, …) to staff
 * browsers — select only what a board shows. P2-15: boards load ACTIVE orders
 * separately from the recent-history window so a busy day can't push a live
 * order out of the "latest 100".
 */
import type { OrderStatus, Prisma } from '@prisma/client';
import { staffCustomerName } from '@/lib/phone-order';
import { kitchenSettingsOf, type KitchenSettings } from '@/lib/kitchen-settings';

export const STAFF_USER_SELECT = { id: true, name: true, phone: true } as const;

/** Statuses an operator still has to act on (admin board "Active" + kitchen columns + rider legs). */
export const ACTIVE_BOARD_STATUSES: OrderStatus[] = [
  'RECEIVED', 'ACCEPTED', 'PREPARING', 'READY',
  'RIDER_ASSIGNED', 'RIDER_REACHED_RESTAURANT', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'RIDER_REACHED_CUSTOMER',
  'DELIVERY_OTP_FAILED', 'CUSTOMER_UNREACHABLE',
];

/** Kitchen columns. */
export const KITCHEN_STATUSES: OrderStatus[] = ['RECEIVED', 'ACCEPTED', 'PREPARING', 'READY'];

/** Recent (any status) orders shown under the active ones on the admin board. */
export const BOARD_RECENT_LIMIT = 100;

/** Never for staff screens: the delivery code proves the rider met the customer, and the account name behind a phone order. */
export function forStaff<T extends object>(o: T): Omit<T, 'deliveryOtp' | 'clientRequestId'> {
  const { deliveryOtp: _otp, clientRequestId: _key, ...rest } = o as T & { deliveryOtp?: unknown; clientRequestId?: unknown };
  const order = rest as Parameters<typeof staffCustomerName>[0];
  if (order.source === 'PHONE' && order.customer) order.customer = { ...order.customer, name: staffCustomerName(order) };
  return rest as Omit<T, 'deliveryOtp' | 'clientRequestId'>;
}

/** Include for admin board rows. */
export const ADMIN_BOARD_INCLUDE = {
  phoneOrder: { select: { callerName: true } },
  customer: { select: STAFF_USER_SELECT },
  items: true,
  address: true,
  assignment: { select: { status: true, rider: { select: { id: true, user: { select: STAFF_USER_SELECT } } } } },
  payments: { select: { status: true, method: true } },
} satisfies Prisma.OrderInclude;

/** Include for kitchen board rows (combo constituents for the breakdown). */
export const KITCHEN_BOARD_INCLUDE = {
  phoneOrder: { select: { callerName: true } },
  items: { include: { combo: { include: { items: { include: { menuItem: { select: { name: true } } } } } } } },
  customer: { select: STAFF_USER_SELECT },
  reservation: { select: { table: { select: { name: true } } } },
  assignment: { select: { status: true } }, // whether a rider has it, never who
} satisfies Prisma.OrderInclude;

/**
 * Admin board rows: every active order + the most recent BOARD_RECENT_LIMIT of
 * any status, de-duplicated, newest first.
 */
export async function loadAdminBoardOrders(
  prisma: { order: { findMany: (args: any) => Promise<any[]> } },
  branchIds: string[],
) {
  const [active, recent] = await Promise.all([
    prisma.order.findMany({
      where: { branchId: { in: branchIds }, status: { in: ACTIVE_BOARD_STATUSES } },
      include: ADMIN_BOARD_INCLUDE,
      orderBy: { placedAt: 'desc' },
    }),
    prisma.order.findMany({
      where: { branchId: { in: branchIds } },
      include: ADMIN_BOARD_INCLUDE,
      orderBy: { placedAt: 'desc' },
      take: BOARD_RECENT_LIMIT,
    }),
  ]);
  const seen = new Set<string>();
  return [...active, ...recent]
    .filter((o) => (seen.has(o.id) ? false : (seen.add(o.id), true)))
    .sort((a, b) => new Date(b.placedAt).getTime() - new Date(a.placedAt).getTime())
    .map(forStaff);
}

/** Pre-compute `comboBreakdown` per line so the kitchen client stays dumb. */
export function withComboBreakdown<T extends { items: any[] }>(o: T) {
  return {
    ...forStaff(o),
    items: o.items.map((i: any) => ({
      ...i,
      comboBreakdown: i.combo
        ? (i.combo.items as any[]).map((ci) => ({ name: ci.menuItem?.name ?? 'Unknown item', qty: ci.quantity }))
        : null,
    })),
  };
}

/** Each branch's kitchen settings: one kitchen screen can show the orders of several restaurants. */
export async function loadKitchenSettings(
  prisma: { branch: { findMany: (args: any) => Promise<any[]> } },
  branchIds: string[],
): Promise<Record<string, KitchenSettings>> {
  const branches = await prisma.branch.findMany({
    where: { id: { in: branchIds } },
    select: { id: true, restaurant: { select: { storefrontConfig: true } } },
  });
  return Object.fromEntries(branches.map((b) => [b.id, kitchenSettingsOf(b.restaurant.storefrontConfig)]));
}
