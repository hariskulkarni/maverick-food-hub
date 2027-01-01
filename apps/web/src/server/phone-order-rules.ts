/** When a phone order may still be paid. Kept free of the order code, so the payment code can use it. */
import { createHash, createHmac } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { LATE_MONEY_MS } from '@/lib/phone-order';
import { branchOrdering } from './branch-pause';
import { isCategoryAvailableNow, isComboOrderable, isDishAvailableNow, notServedMessage, servingTime } from './category-availability';
import { prisma } from './db';
import { isBranchOpenAt } from './operating-hours';
import { checkoutGateway } from './payments';
import { optionIdsFromSummary } from './reorder';

/** Order.cancelReason of an order replaced by a changed one. */
export const PHONE_ORDER_CHANGED = 'Changed by the restaurant before payment';

/** The secret in the payment link. Made from the id, so staff can see the link again while only its hash is stored. */
export function phoneOrderToken(id: string): string {
  const secret = process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET;
  if (!secret) throw new Error('NEXTAUTH_SECRET is required');
  const token = createHmac('sha256', secret).update(`phone-order:${id}`).digest().subarray(0, 24).toString('base64url');
  return token.replace(/[-_]$/, 'x'); // phones leave a closing dash out of the link
}
export const phoneTokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

/** Only Razorpay sends late and double payments back by itself. The test gateway stands in for it outside production. */
export async function phonePaymentsAvailable(restaurantId: string): Promise<boolean> {
  const key = await checkoutGateway(restaurantId);
  return key === 'RAZORPAY' || (!key && (process.env.NODE_ENV !== 'production' || process.env.DEMO_MODE === 'true'));
}
export const NO_PHONE_PAYMENTS = 'Payment links need Razorpay. Connect Razorpay in Settings to take phone orders.';

type BranchRow = Prisma.BranchGetPayload<{ include: { hours: true; restaurant: { select: { status: true } } } }>;

/** Why the branch cannot cook an order now (or at the scheduled time), or null. */
export async function branchClosed(branch: BranchRow, scheduledFor: Date | null, now = new Date()): Promise<string | null> {
  if (branch.restaurant.status !== 'ACTIVE') return 'The restaurant is not taking orders right now.';
  const ordering = await branchOrdering(branch);
  if (!ordering.open) return ordering.message;
  const at = servingTime(scheduledFor, now);
  return isBranchOpenAt(branch.hours, at).isOpen ? null : at === now ? 'The restaurant is closed now.' : 'The restaurant is closed at the chosen time.';
}

/** Why an order already made cannot be cooked any more, or null: the branch closed or paused, or a dish ran out. */
export async function orderUnavailable(orderId: string, now = new Date()): Promise<string | null> {
  const o = await prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      scheduledFor: true,
      branch: { include: { hours: true, restaurant: { select: { status: true } } } },
      items: {
        where: { isFreebie: false },
        select: {
          name: true, selectedVariantName: true, modifiersSummary: true,
          menuItem: { include: { category: { include: { availabilities: true } }, availabilities: true, variants: true, modifierGroups: { include: { options: true } } } },
          combo: { include: { items: { include: { menuItem: { select: { isAvailable: true } } } } } },
        },
      },
    },
  });
  const closed = await branchClosed(o.branch, o.scheduledFor, now);
  if (closed) return closed;
  const at = servingTime(o.scheduledFor, now);
  for (const { name, selectedVariantName, modifiersSummary, menuItem: m, combo: c } of o.items) {
    if (c ? !isComboOrderable(c) : !m?.isAvailable) return `${name} is sold out.`;
    if (!m) continue;
    if (!isCategoryAvailableNow(m.category, at).available || !isDishAvailableNow(m.availabilities, at).available) return notServedMessage(name, at, now);
    const size = m.variants.find((v) => v.name === selectedVariantName);
    if (size && !size.isAvailable) return `${name} (${size.name}) is sold out.`;
    const options = m.modifierGroups.flatMap((g) => g.options);
    const chosen = optionIdsFromSummary(modifiersSummary, options) ?? []; // a renamed add-on is still the same food
    const gone = options.find((x) => chosen.includes(x.id) && !x.isAvailable);
    if (gone) return `${name}: ${gone.name} is sold out.`;
  }
  return null;
}

/** Why the customer may not start paying a phone order now, or null. */
export async function phonePayRefusal(orderId: string, now = new Date()): Promise<string | null> {
  const p = await prisma.phoneOrder.findUnique({ where: { orderId }, select: { closedReason: true, expiresAt: true } });
  if (!p) return 'The restaurant changed this order. Open the link again to see the new one.';
  if (p.closedReason) return 'This order is closed. Please call the restaurant.';
  if (p.expiresAt <= now) return 'The time to pay for this order has ended. Please call the restaurant.';
  const gone = await orderUnavailable(orderId, now);
  return gone && `${gone} Please call the restaurant.`;
}

/**
 * Must money for this unpaid phone order go back instead of starting the kitchen? Never when it came in time.
 * Up to 15 minutes late it still counts if the order can be cooked now.
 */
export async function phoneMoneyTooLate(orderId: string, capturedAt: Date, now = new Date()): Promise<string | null> {
  const p = await prisma.phoneOrder.findUnique({ where: { orderId }, select: { expiresAt: true } });
  if (!p || capturedAt <= p.expiresAt) return null;
  if (capturedAt.getTime() > p.expiresAt.getTime() + LATE_MONEY_MS) return 'Paid after the payment link had ended';
  const gone = await orderUnavailable(orderId, now);
  return gone && `Paid after the payment link had ended. ${gone}`;
}
