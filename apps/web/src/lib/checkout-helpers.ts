/**
 * Pure checkout helpers shared by the checkout form and the order tracker (no DOM, unit-tested).
 */
import { money } from './utils';

export const PICKUP_PREPAID = 'Pickup orders are paid online before the restaurant starts cooking. Please pay online, or choose delivery.';

/** Most pieces of one dish in an order. The order and quote APIs refuse more. */
export const MAX_PER_DISH = 50;
/** Most rupees of the wallet one order may use. Points have LOYALTY_MAX_REDEEM_PER_ORDER. */
export const WALLET_MAX_PER_ORDER = 500;
/** How far ahead an order may be scheduled. */
export const MAX_SCHEDULE_DAYS = 7;
export const tooFarAhead = (when: Date, now = Date.now()) => when.getTime() > now + MAX_SCHEDULE_DAYS * 86_400_000;
export const TOO_FAR_AHEAD = 'You can schedule an order up to 7 days ahead.';

export type CheckoutMethod = 'RAZORPAY' | 'PHONEPE' | 'COD' | 'WALLET';

/**
 * The PaymentMethod to submit. A ₹0 order (wallet/points/discounts cover everything) is settled by
 * WALLET — the server refuses WALLET for anything still owed and refuses a gateway for ₹0.
 */
export function submitMethod(chosen: 'RAZORPAY' | 'PHONEPE' | 'COD', total: number | null | undefined): CheckoutMethod {
  return typeof total === 'number' && total <= 0 ? 'WALLET' : chosen;
}

/**
 * Customer-safe message from a failed API response body. The order API answers
 * `{ error, detail? }` (or plain text); never show raw JSON in a toast.
 */
export function apiErrorMessage(raw: string, fallback = 'Something went wrong. Please try again.'): string {
  const text = (raw || '').trim();
  if (!text) return fallback;
  try {
    const j = JSON.parse(text) as unknown;
    if (j && typeof j === 'object') {
      const o = j as Record<string, unknown>;
      // placeOrder's 500 carries the specific reason in `detail` ("Restaurant is closed…").
      const detail = typeof o.detail === 'string' ? o.detail : null;
      const error = typeof o.error === 'string' ? o.error : null;
      if (error && error !== 'Failed to place order') return error;
      if (detail) return detail;
      if (error) return error;
      if (Array.isArray(o.issues) || o.fieldErrors) return 'Some order details are invalid. Please review your cart.';
    }
    return fallback;
  } catch {
    // Plain text: show it unless it looks like markup / a stack.
    return text.length <= 200 && !text.startsWith('<') ? text : fallback;
  }
}

export interface CheckoutAttempt { id: string | undefined; request: string; at: number }
const ATTEMPT_MS = 30 * 60_000;

/**
 * The id sent with an order. The same request keeps its id, so pressing again after a lost answer finds the order
 * already made. A changed cart gets a new one, and so does an old attempt: that is someone ordering the same again.
 */
export function checkoutAttempt(prev: CheckoutAttempt | null, request: string, now = Date.now()): CheckoutAttempt {
  if (prev && prev.request === request && now - prev.at < ATTEMPT_MS) return prev;
  // Missing in old web views; the server accepts an order without an id.
  return { id: crypto.randomUUID?.(), request, at: now };
}

/** What to say when the answer to "place order" never arrived: the order may exist. */
export function lostReplyMessage(attempt: CheckoutAttempt): string {
  const may = 'We lost the connection, so your order may already be saved.';
  // Without an id the server cannot tell a second press from a second order.
  return attempt.id
    ? `${may} It’s safe to press the button again: the same cart won’t be ordered twice.`
    : `${may} Please check your orders before you try again.`;
}

/** An amount the customer pays or gets back, to the paisa: it has to match what the gateway charges. */
export const exactMoney = (n: number) => money(n, { decimal: true });

/** Order statuses from which the customer can (re)start an online payment. */
export const PAYABLE_ORDER_STATUSES = ['PAYMENT_PENDING', 'PAYMENT_FAILED'] as const;

export function canPayNow(order: { status: string; paymentMethod?: string | null }): boolean {
  return (
    (PAYABLE_ORDER_STATUSES as readonly string[]).includes(order.status) &&
    (order.paymentMethod === 'RAZORPAY' || order.paymentMethod === 'PHONEPE')
  );
}

export type OrderPaymentState = 'PAID' | 'CONFIRMING' | 'UNCONFIRMED' | 'UNPAID' | 'REFUNDED' | 'CASH' | 'WALLET';

/** How the order page describes the money for an order, from the rows it already loads. */
export function orderPaymentState(order: {
  status: string;
  paymentMethod?: string | null;
  payments?: { status: string; method: string }[];
}): OrderPaymentState {
  // Refunded in parts, say to the wallet and the card, the payment itself still reads as captured.
  if (order.status === 'REFUNDED') return 'REFUNDED';
  // An online payment row outranks the order's method: cash orders can be paid online at the door.
  const online = (order.payments ?? []).filter((p) => p.method === 'RAZORPAY' || p.method === 'PHONEPE');
  if (online.some((p) => p.status === 'CAPTURED')) return 'PAID';
  // A delivered cash order whose online payment went back was paid in cash; a real full refund moves the status on.
  if (online.some((p) => p.status === 'REFUNDED')) return order.paymentMethod === 'COD' && order.status === 'DELIVERED' ? 'CASH' : 'REFUNDED';
  if (order.paymentMethod === 'COD') return 'CASH';
  if (order.paymentMethod === 'WALLET') return 'WALLET';
  if (online.some((p) => p.status === 'AUTHORIZED')) return 'CONFIRMING';
  // An open attempt proves neither that money was taken nor that it was not.
  return canPayNow(order) && online.some((p) => p.status === 'PENDING') ? 'UNCONFIRMED' : 'UNPAID';
}

/**
 * An online order whose money never arrived: still waiting for it, or cancelled without it (unpaid orders are
 * closed as CANCELLED_BY_ADMIN after a day). Paid, cash, wallet and refunded orders are never this.
 */
export function moneyNeverArrived(order: Parameters<typeof orderPaymentState>[0]): boolean {
  if ((PAYABLE_ORDER_STATUSES as readonly string[]).includes(order.status)) return true;
  return order.status.startsWith('CANCELLED') && ['UNPAID', 'UNCONFIRMED', 'CONFIRMING'].includes(orderPaymentState(order));
}

/** The payment of an order in words, for order lists, staff screens and downloads. */
export const PAYMENT_STATE_LABEL: Record<OrderPaymentState, string> = {
  PAID: 'Paid online',
  CONFIRMING: 'Not confirmed yet',
  UNCONFIRMED: 'Not paid',
  UNPAID: 'Not paid',
  REFUNDED: 'Refunded',
  CASH: 'Cash',
  WALLET: 'Wallet and rewards',
};

/**
 * In the notes of waived cash that a dedicated rider gave to the restaurant. It stays true when the rider changes.
 * Waived cash without it went back to the customer or was written off.
 */
export const RESTAURANT_HAS_CASH = 'The restaurant has this cash.';

/**
 * How much a cash order was paid twice, in rupees: the rider's cash was kept and an online payment arrived too.
 * Giving back up to this much returns extra money and leaves the order as it is. Waived cash went back to the customer, unless the
 * restaurant has it.
 */
export function paidTwice(order: {
  paymentMethod: string;
  total: unknown;
  payments: { providerName: string | null; status: string; amount: unknown; extraCapturedAt?: unknown }[];
  codCollection?: { status: string; amountCollected: unknown; notes?: string | null } | null;
}): number {
  const cod = order.codCollection;
  if (order.paymentMethod !== 'COD' || !cod || (cod.status === 'WAIVED' && !cod.notes?.includes(RESTAURANT_HAS_CASH))) return 0;
  const cash = Number(cod.amountCollected ?? 0);
  const online = order.payments
    .filter((p) => (p.providerName === 'razorpay' || p.providerName === 'phonepe') && (p.status === 'CAPTURED' || p.status === 'REFUNDED') && !p.extraCapturedAt)
    .reduce((s, p) => s + Number(p.amount), 0);
  return Math.max(0, Math.round(Math.min(cash, online, cash + online - Number(order.total)) * 100) / 100);
}

export type MoneyBack = 'REFUNDING' | 'REFUND_SENT' | 'NOT_REFUNDED';

/** Where the money of a closed, paid order stands. Cancelling alone sends nothing back: a person decides that. */
export function moneyBack(
  payments: { id: string; status: string; extraCapturedAt: Date | null }[],
  refunds: { paymentId: string | null; status: string }[]
): MoneyBack {
  if (refunds.some((r) => r.status === 'PENDING')) return 'REFUNDING';
  // Late and extra payments go back by themselves, once. After a refusal a person has to send the refund again.
  if (payments.some((p) => p.extraCapturedAt && p.status !== 'REFUNDED' && !refunds.some((r) => r.paymentId === p.id))) return 'REFUNDING';
  return refunds.some((r) => r.status === 'COMPLETED') || payments.some((p) => p.status === 'REFUNDED') ? 'REFUND_SENT' : 'NOT_REFUNDED';
}

/** A failed refund that was tried again since, for at least as much: the newer attempt tells the story. */
export function sentAgain<R extends { paymentId: string | null; status: string; amount: unknown; createdAt: Date }>(r: R, all: R[]): boolean {
  return r.status === 'FAILED' && !!r.paymentId && all.some((n) => n.paymentId === r.paymentId && n.createdAt > r.createdAt && Number(n.amount) >= Number(r.amount));
}

/** Bank reference the customer can quote, from Refund.providerData. Null when the gateway has not sent one. */
export function refundBankRef(providerData: unknown): string | null {
  const arn = (providerData as { arn?: unknown } | null)?.arn;
  return typeof arn === 'string' && arn ? arn : null;
}

/** A dish with sizes costs what its size costs: the lowest price of the sizes on sale, `from` when others cost more. */
export function shownPrice(ownPrice: number, sizes: { price: number; isAvailable: boolean }[] = []): { price: number; bySize: boolean; from: boolean } {
  const priced = sizes.filter((v) => v.price > 0);
  const onSale = priced.filter((v) => v.isAvailable);
  const prices = (onSale.length ? onSale : priced).map((v) => v.price);
  if (!prices.length) return { price: ownPrice, bySize: false, from: false };
  const price = Math.min(...prices);
  return { price, bySize: true, from: prices.some((p) => p > price) };
}
