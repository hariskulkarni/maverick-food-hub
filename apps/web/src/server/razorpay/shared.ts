/** Helpers shared by the Razorpay refund, dispute and daily jobs. */
import type { Payment } from '@prisma/client';
import { prisma } from '../db';
import { log } from '../log';
import { checkAndStamp, recipientsForRestaurant } from '../alerts';
import { notify } from '../notifications';
import { ownerRestaurantId, resolveRazorpayForPayment, TEST_OWNER } from '../payments/razorpay-creds';
import { pushToPlatformOps } from '../safety/staff-alert';

/** Razorpay's id for the money itself (pay_...). Old rows kept it in providerRef. */
export function gatewayPaymentIdOf(p: Pick<Payment, 'gatewayPaymentId' | 'providerRef'>): string | null {
  return p.gatewayPaymentId ?? (p.providerRef?.startsWith('pay_') ? p.providerRef : null);
}

/** The payment Razorpay names, but only when `owner`'s keys collected it. Null for unknown or someone else's. */
export async function ownedPayment(owner: string, gatewayPaymentId: string): Promise<Payment | null> {
  const p = await prisma.payment.findFirst({
    where: { providerName: 'razorpay', OR: [{ gatewayPaymentId }, { gatewayPaymentId: null, providerRef: gatewayPaymentId }] },
  });
  if (!p) return null;
  const ownerId = p.credentialOwnerId ?? (await resolveRazorpayForPayment(p))?.ownerId;
  if (ownerId === owner) return p;
  log.warn({ paymentId: p.id, owner }, 'razorpay: ignored an entity naming a payment of another owner');
  return null;
}

/**
 * Email the key owner's admins and every super admin, and push to platform staff. True when an email was sent,
 * or with `waitForPush` when a push was. Without it a slow push service holds nobody up.
 * One alert per (kind, entity) within `windowMin`; never throws.
 * Nobody is woken for a payment made with test keys: it counts as sent, and the Razorpay screens still show it.
 */
export async function alertOperators(a: {
  ownerId: string | null;
  /** The order's restaurant, when it must know too and the key owner may be someone else. */
  restaurantId?: string;
  kind: string;
  entityId: string;
  subject: string;
  body: string;
  windowMin?: number;
  waitForPush?: boolean;
}): Promise<boolean> {
  if (a.ownerId?.startsWith(TEST_OWNER)) {
    log.info({ kind: a.kind, entityId: a.entityId }, 'razorpay: test payment, no operator alert');
    return true;
  }
  try {
    if (a.windowMin && (await checkAndStamp('Razorpay', a.entityId, a.kind, {}, a.windowMin)).skipped) return false;
    const push = pushToPlatformOps(
      { title: 'A payment needs attention', body: a.subject, url: '/platform/orders', tag: `razorpay-${a.kind}-${a.entityId}` },
      `alert.razorpay.${a.kind}`,
    );
    const owner = a.ownerId && ownerRestaurantId(a.ownerId);
    const recipients = new Set(await recipientsForRestaurant(owner));
    if (a.restaurantId && a.restaurantId !== owner) for (const to of await recipientsForRestaurant(a.restaurantId)) recipients.add(to);
    let sent = false;
    for (const to of recipients) {
      const r = await notify.email({ to, subject: a.subject, body: a.body, template: `alert.razorpay.${a.kind}` });
      sent ||= r.ok;
    }
    if (sent) return true;
    const pushed = push.then((r) => {
      if (!r.sent) log.error({ kind: a.kind, entityId: a.entityId }, 'razorpay: operator alert reached nobody');
      return r.sent > 0;
    });
    return a.waitForPush ? await pushed : false;
  } catch (e) {
    log.error({ err: (e as Error).message, kind: a.kind, entityId: a.entityId }, 'razorpay: operator alert failed');
    return false;
  }
}
