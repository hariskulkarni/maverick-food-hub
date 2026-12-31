/** Helpers shared by the Razorpay refund, dispute and daily jobs. */
import type { Payment } from '@prisma/client';
import { prisma } from '../db';
import { log } from '../log';
import { checkAndStamp, recipientsForRestaurant } from '../alerts';
import { notify } from '../notifications';
import { resolveRazorpayForPayment } from '../payments/razorpay-creds';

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
 * Email the key owner's admins and every super admin. True when at least one was sent.
 * One alert per (kind, entity) within `windowMin`; never throws.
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
}): Promise<boolean> {
  try {
    if (a.windowMin && (await checkAndStamp('Razorpay', a.entityId, a.kind, {}, a.windowMin)).skipped) return false;
    const owner = a.ownerId && a.ownerId !== 'platform' ? a.ownerId : null;
    const recipients = new Set(await recipientsForRestaurant(owner));
    if (a.restaurantId && a.restaurantId !== owner) for (const to of await recipientsForRestaurant(a.restaurantId)) recipients.add(to);
    let sent = false;
    for (const to of recipients) {
      const r = await notify.email({ to, subject: a.subject, body: a.body, template: `alert.razorpay.${a.kind}` });
      sent ||= r.ok;
    }
    if (!sent) log.error({ kind: a.kind, entityId: a.entityId }, 'razorpay: operator alert reached nobody');
    return sent;
  } catch (e) {
    log.error({ err: (e as Error).message, kind: a.kind, entityId: a.entityId }, 'razorpay: operator alert failed');
    return false;
  }
}
