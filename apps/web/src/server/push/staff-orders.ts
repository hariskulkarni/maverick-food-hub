/**
 * Alerts to the restaurant's own people: new order, still not accepted, customer not reachable, new table booking.
 *
 * Web push is the channel that always works (no SMS or email account needed).
 * pushToStaff journals each person as SENT or FAILED, so an alert nobody
 * received is on record as not delivered.
 *
 * None of these functions throws.
 */
import { OrderStatus } from '@prisma/client';
import { prisma } from '../db';
import { log } from '../log';
import { notify } from '../notifications';
import { kitchenBranches, kitchenKey } from '../kitchen-branches';
import { checkAndStamp, phoneRecipientsForRestaurant } from '../alerts';
import { restaurantEmailRecipients } from '../reviews/review-alerts';
import { branchStaffUserIds, pushToPlatformOps, pushToStaff, type StaffPushResult } from '../safety/staff-alert';
import { brand } from '@/lib/brand';
import { fmtDate } from '@/lib/utils';

/** Minutes between repeats while an order stays unaccepted. */
export const UNACCEPTED_REPEAT_MIN = 2;
const ONCE_MIN = 24 * 60;
/** An order forgotten for a day is a matter for people, not for an endless alarm. */
const GIVE_UP_MIN = 24 * 60;
const NOBODY: StaffPushResult = { targets: 0, sent: 0 };

const team = { id: true, ownerUserId: true, members: { select: { userId: true, user: { select: { suspendedAt: true, deletedAt: true } } } } } as const;

/** The order while it still waits for the restaurant, else null. */
async function waitingOrder(orderId: string) {
  const o = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true, code: true, status: true,
      branch: { select: { id: true, name: true, restaurant: { select: { ...team, parent: { select: team } } } } },
    },
  });
  return o?.status === OrderStatus.RECEIVED ? o : null;
}

/** Owner and team, plus the parent restaurant's: they work the same order board (tenancy.ts). */
async function staffIds(o: NonNullable<Awaited<ReturnType<typeof waitingOrder>>>): Promise<string[]> {
  const teams = [o.branch.restaurant, ...(o.branch.restaurant.parent ? [o.branch.restaurant.parent] : [])];
  const limits = await kitchenBranches(teams.flatMap((t) => t.members.map((m) => m.userId)), teams.map((t) => t.id));
  return [...new Set(teams.flatMap((t) => [
    t.ownerUserId,
    ...t.members.filter((m) => !m.user.suspendedAt && !m.user.deletedAt && (limits.get(kitchenKey(m.userId, t.id))?.includes(o.branch.id) ?? true)).map((m) => m.userId),
  ]))];
}

/** Call once, right after an order becomes RECEIVED. */
export async function pushNewOrderToStaff(orderId: string): Promise<StaffPushResult> {
  try {
    const o = await waitingOrder(orderId);
    if (!o) return NOBODY;
    return await pushToStaff(
      await staffIds(o),
      { title: `New order ${o.code}`, body: `${o.branch.name}: tap to accept it.`, url: '/kitchen', tag: `order-${o.id}` },
      'staff.order_new',
    );
  } catch (e) {
    log.error({ err: (e as Error).message, orderId }, 'new-order staff alert failed');
    return NOBODY;
  }
}

/**
 * Call on every scan for each order that is still RECEIVED past the limit.
 * Repeats itself every UNACCEPTED_REPEAT_MIN; SMS and email go out once.
 */
export async function alertUnacceptedOrder(orderId: string, waitingMin: number): Promise<StaffPushResult> {
  if (waitingMin > GIVE_UP_MIN) return NOBODY;
  try {
    const o = await waitingOrder(orderId);
    if (!o) return NOBODY;
    if ((await checkAndStamp('Order', o.id, 'staff.order_unaccepted', { waitingMin }, UNACCEPTED_REPEAT_MIN)).skipped) return NOBODY;
    const result = await pushToStaff(
      await staffIds(o),
      { title: `Order ${o.code} is still waiting`, body: `${o.branch.name}: not accepted for ${waitingMin} min. Tap to accept or reject it.`, url: '/kitchen', tag: `order-${o.id}`, kind: 'late' },
      'staff.order_unaccepted',
    );
    if (!(await checkAndStamp('Order', o.id, 'staff.order_unaccepted.message', {}, ONCE_MIN)).skipped) {
      const restaurantId = o.branch.restaurant.id;
      const body = `${brand.name}: Order ${o.code} at ${o.branch.name} is still waiting. Please accept or reject it in your orders screen now.`;
      const common = { body, template: 'staff.order_unaccepted', restaurantId, meta: { orderId: o.id } };
      const [phones, emails] = await Promise.all([phoneRecipientsForRestaurant(restaurantId, o.branch.id), restaurantEmailRecipients(restaurantId)]);
      await Promise.all([
        ...phones.map((to) => notify.sms({ ...common, to })),
        ...emails.map((to) => notify.email({ ...common, to, subject: `Order ${o.code} is still waiting` })),
      ]);
    }
    return result;
  } catch (e) {
    log.error({ err: (e as Error).message, orderId }, 'unaccepted-order staff alert failed');
    return NOBODY;
  }
}

/** A rider at the door is stuck: platform staff and the restaurant can both help. */
async function pushRiderStuckToStaff(orderId: string, template: string, tag: string, text: (code: string, branch: string) => { title: string; body: string }): Promise<void> {
  try {
    const o = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, select: { code: true, branchId: true, branch: { select: { name: true, restaurantId: true } } } });
    const alert = { ...text(o.code, o.branch.name), tag: `${tag}-${orderId}` };
    await Promise.all([
      pushToPlatformOps({ ...alert, url: '/platform/live-ops' }, template),
      pushToStaff(await branchStaffUserIds(o.branchId), { ...alert, url: '/admin/orders' }, template, o.branch.restaurantId),
    ]);
  } catch (e) {
    log.error({ err: (e as Error).message, orderId, template }, 'stuck-rider staff alert failed');
  }
}

export const pushCustomerUnreachableToStaff = (orderId: string) =>
  pushRiderStuckToStaff(orderId, 'staff.customer_unreachable', 'unreachable', (code, branch) => ({
    title: `Customer not reachable: ${code}`,
    body: `${branch}: the rider is at the door and cannot reach the customer. Please help.`,
  }));

/** Too many wrong delivery codes: the rider cannot finish the order any more. */
export const pushCodeLockedToStaff = (orderId: string) =>
  pushRiderStuckToStaff(orderId, 'staff.delivery_code_locked', 'code-locked', (code, branch) => ({
    title: `Delivery code locked: ${code}`,
    body: `${branch}: the code was wrong too many times. Call the rider and the customer.`,
  }));

/** Call once a guest's table booking is confirmed. */
export async function pushNewBookingToStaff(reservationId: string): Promise<void> {
  try {
    const r = await prisma.reservation.findUniqueOrThrow({
      where: { id: reservationId },
      select: { code: true, partySize: true, reservedAt: true, branchId: true, branch: { select: { name: true, restaurantId: true } } },
    });
    await pushToStaff(
      await branchStaffUserIds(r.branchId),
      { title: `New table booking ${r.code}`, body: `${r.branch.name}: table for ${r.partySize}, ${fmtDate(r.reservedAt)}.`, url: '/admin/reservations', tag: `booking-${reservationId}` },
      'staff.booking_new',
      r.branch.restaurantId,
    );
  } catch (e) {
    log.error({ err: (e as Error).message, reservationId }, 'new-booking staff alert failed');
  }
}
