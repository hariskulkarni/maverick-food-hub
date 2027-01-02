/** What may be refunded on an order, and where the money can go: the refund form of /platform/orders and of the staff app. */
import { paidTwice } from '@/lib/checkout-helpers';

const REFUNDABLE = ['DELIVERED', 'DELIVERY_FAILED', 'CANCELLED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_RESTAURANT', 'CANCELLED_BY_ADMIN', 'REFUND_PENDING', 'REFUND_INITIATED'];
export type Destination = 'WALLET' | 'ORIGINAL_PAYMENT';

export interface RefundableOrder {
  id: string;
  status: string;
  total: number | string;
  walletApplied?: number | string;
  paymentMethod: string;
  codCollection?: { status: string; amountCollected: number | string | null; notes?: string | null } | null;
  payments?: { id?: string; status: string; amount?: number | string; providerName: string | null; credentialOwnerId?: string | null; extraCapturedAt?: string | null; gatewayPaymentId?: string | null; providerRef?: string | null }[];
  refunds?: { amount: number | string; status: string; paymentId?: string | null }[];
}

export type Holder = 'RESTAURANT' | 'FLAVRLY' | 'UNKNOWN' | 'CASH' | 'WALLET' | 'NO_GATEWAY' | 'UNPAID';

/** Who holds the money the customer paid. UNKNOWN is only for gateway payments: cash and wallet never had an account. */
export function collectedBy(order: Pick<RefundableOrder, 'payments' | 'paymentMethod'>): Holder {
  const paid = order.payments?.find((p) => p.status === 'CAPTURED' && !p.extraCapturedAt);
  if (!paid) return order.paymentMethod === 'COD' ? 'CASH' : 'UNPAID';
  switch (paid.providerName) {
    case 'youpi': return 'RESTAURANT';
    case 'cod': return 'CASH';
    case 'wallet': return 'WALLET';
    case 'razorpay':
    case 'phonepe':
      return !paid.credentialOwnerId ? 'UNKNOWN' : paid.credentialOwnerId === 'platform' ? 'FLAVRLY' : 'RESTAURANT';
    default: return 'NO_GATEWAY';
  }
}

/** The destinations refundOrder() accepts for this order. */
export function destinations(order: Pick<RefundableOrder, 'payments'>): Destination[] {
  const paid = order.payments?.find((p) => p.status === 'CAPTURED' && !p.extraCapturedAt);
  // Direct UPI: the restaurant's bank has the money, and wallet credit is refused.
  if (paid ? paid.providerName === 'youpi' : order.payments?.some((p) => p.providerName === 'youpi')) return ['ORIGINAL_PAYMENT'];
  const reversible =
    paid?.providerName === 'razorpay' ? !!paid.gatewayPaymentId || !!paid.providerRef?.startsWith('pay_')
    : paid?.providerName === 'phonepe' ? !!paid.providerRef
    : !!paid && (!paid.providerName || paid.providerName === 'mock');
  return reversible ? ['ORIGINAL_PAYMENT', 'WALLET'] : ['WALLET'];
}

const HOLDER_NOTE: Partial<Record<Holder, string>> = {
  UNKNOWN: 'We have no record of whose account collected this payment. Check that first. If the restaurant collected it, a wallet refund makes Flavrly owe the money.',
  CASH: 'This is a cash order, so no online payment can be returned. The refund goes to the wallet. Check that the cash was really paid.',
  WALLET: 'The customer paid from their Flavrly wallet, so the refund goes back there.',
  NO_GATEWAY: 'No payment gateway is recorded for this payment. A refund to the original payment is only written down here, and no money moves.',
  UNPAID: 'No completed payment is recorded for this order. Check that the customer really paid before you refund.',
};

export function resultText(status: string, destination: Destination, amount: string, note?: string): string {
  if (note) return note;
  if (status === 'COMPLETED') return destination === 'WALLET' ? `${amount} is in the customer's wallet.` : `${amount} was returned to the original payment method.`;
  if (status === 'FAILED') return `The gateway refused this refund of ${amount}. No money was returned.`;
  return `${amount} was sent to the payment gateway. It is not final yet. This page shows Refunded once the gateway confirms.`;
}

/** Said beside the destination the person chose. */
export const holderNote = (holder: Holder, destination: Destination | null): string | null =>
  holder === 'RESTAURANT'
    ? destination === 'WALLET'
      ? 'The restaurant collected this money in its own account. If you refund to the wallet, Flavrly owes the customer this amount and must recover it from the restaurant.'
      : 'The restaurant collected this money in its own account, so the refund comes from there.'
    : HOLDER_NOTE[holder] ?? null;

export function refundPlan(order: RefundableOrder) {
  // As on the server: failed refunds moved no money, and refunds of an extra payment are not this order's money.
  const extra = new Set((order.payments ?? []).filter((p) => p.extraCapturedAt).map((p) => p.id));
  const live = (order.refunds ?? []).filter((r) => r.status !== 'FAILED' && !(r.paymentId && extra.has(r.paymentId)));
  const alreadyRefunded = live.reduce((s, r) => s + Number(r.amount), 0);
  const waiting = live.some((r) => r.status === 'PENDING');
  const holder = collectedBy(order);
  // A wallet order has a total of 0. Its money is still out only while the order was never cancelled: cancelling gives it back.
  const paid = holder === 'WALLET' && ['DELIVERED', 'DELIVERY_FAILED'].includes(order.status) ? Number(order.walletApplied ?? 0) : Number(order.total);
  // Cash and online both kept: both can go back, and the one paid too much is suggested first.
  const twice = paidTwice({ ...order, payments: (order.payments ?? []).map((p) => ({ ...p, amount: p.amount ?? 0 })) });
  const remaining = Math.max(0, Math.round((paid + twice - alreadyRefunded) * 100) / 100);
  const extraLeft = Math.round((twice - alreadyRefunded) * 100) / 100;
  const manual = !!order.payments?.some((p) => p.status === 'CAPTURED' && p.providerName === 'youpi');
  const accepted = destinations(order);
  return {
    holder, twice, remaining, alreadyRefunded, manual, accepted,
    suggested: extraLeft > 0 ? extraLeft : remaining,
    // The original payment method is what /refunds promises. The wallet is preselected only for cash and wallet orders.
    preselected: (accepted.includes('ORIGINAL_PAYMENT') ? 'ORIGINAL_PAYMENT' : holder === 'CASH' || holder === 'WALLET' ? 'WALLET' : null) as Destination | null,
    /** Why there is nothing to do here; null when a refund is possible. */
    blocked:
      remaining <= 0
        ? holder === 'WALLET' && order.status.startsWith('CANCELLED') ? 'The customer paid from their Flavrly wallet. Cancelling the order puts that money back by itself, so there is nothing to refund here.'
          : waiting ? 'The full amount has been requested. It is complete once every refund above is confirmed.' : 'Fully refunded. Nothing left to refund.'
        : !REFUNDABLE.includes(order.status) ? 'This order cannot be refunded at its current stage.' : null,
  };
}
