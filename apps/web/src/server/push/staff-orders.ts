/**
 * New-order and "still not accepted" alerts to the restaurant's own people.
 *
 * Web push is the channel that always works (no SMS or email account needed).
 * pushToStaff journals each person as SENT or FAILED, so an alert nobody
 * received is on record as not delivered.
 *
 * Call sites are in orders.ts and escalations.ts. Neither function throws.
 */
import { OrderStatus } from '@prisma/client';
import { prisma } from '../db';
import { log } from '../log';
import { notify } from '../notifications';
import { checkAndStamp, phoneRecipientsForRestaurant } from '../alerts';
import { restaurantEmailRecipients } from '../reviews/review-alerts';
import { pushToStaff, type StaffPushResult } from '../safety/staff-alert';
import { brand } from '@/lib/brand';

/** Minutes between repeats while an order stays unaccepted. */
export const UNACCEPTED_REPEAT_MIN = 2;
const ONCE_MIN = 24 * 60;
/** An order forgotten for a day is a matter for people, not for an endless alarm. */
const GIVE_UP_MIN = 24 * 60;
const NOBODY: StaffPushResult = { targets: 0, sent: 0 };

const team = { ownerUserId: true, members: { select: { userId: true, user: { select: { suspendedAt: true, deletedAt: true } } } } } as const;

/** The order while it still waits for the restaurant, else null. */
async function waitingOrder(orderId: string) {
  const o = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true, code: true, status: true,
      branch: { select: { id: true, name: true, restaurant: { select: { id: true, ...team, parent: { select: team } } } } },
    },
  });
  return o?.status === OrderStatus.RECEIVED ? o : null;
}

/** Owner and team, plus the parent restaurant's: they work the same order board (tenancy.ts). */
function staffIds(o: NonNullable<Awaited<ReturnType<typeof waitingOrder>>>): string[] {
  const teams = [o.branch.restaurant, ...(o.branch.restaurant.parent ? [o.branch.restaurant.parent] : [])];
  return [...new Set(teams.flatMap((t) => [t.ownerUserId, ...t.members.filter((m) => !m.user.suspendedAt && !m.user.deletedAt).map((m) => m.userId)]))];
}

/** Call once, right after an order becomes RECEIVED. */
export async function pushNewOrderToStaff(orderId: string): Promise<StaffPushResult> {
  try {
    const o = await waitingOrder(orderId);
    if (!o) return NOBODY;
    return await pushToStaff(
      staffIds(o),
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
      staffIds(o),
      { title: `Order ${o.code} is still waiting`, body: `${o.branch.name}: not accepted for ${waitingMin} min. Tap to accept or reject it.`, url: '/kitchen', tag: `order-${o.id}` },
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
