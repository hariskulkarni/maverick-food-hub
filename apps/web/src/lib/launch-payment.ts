/**
 * Open the gateway checkout for a payment session returned by POST /api/orders or
 * POST /api/orders/[id]/pay (browser only). Shared by checkout and the order tracker's "Pay now".
 *
 * Nothing here decides that an order is paid: PhonePe and Flavrly PG are reconciled server-side
 * and the status page only polls; Razorpay's handler signature is verified by /api/payments/verify,
 * and every Razorpay outcome short of "paid" goes to the status page, which asks the server.
 */
import { openPhonePeCheckout } from './phonepe-checkout';
import { openRazorpayCheckout } from './razorpay-checkout';

export interface PaymentSessionLike {
  providerName: string;
  providerOrderId?: string;
  amount?: number;
  currency?: string;
  redirectUrl?: string | null;
  publicKey?: string | null;
  checkoutScriptUrl?: string | null;
  /** Razorpay: known customer details, and where its redirect mode posts back to. */
  prefill?: { name?: string; email?: string; contact?: string };
  callbackUrl?: string;
}

export type LaunchResult =
  /** The browser is navigating to the gateway — do nothing else. */
  | { kind: 'redirected' }
  /** Route here next; `notice` is an optional customer message (success / still pending / cancelled). */
  | { kind: 'route'; href: string; notice?: { tone: 'success' | 'info' | 'error'; text: string } };

export async function launchPayment(orderId: string, payment: PaymentSessionLike, opts: { merchantName: string }): Promise<LaunchResult> {
  const orderHref = `/orders/${orderId}`;
  const statusHref = `/checkout/payment-status?orderId=${encodeURIComponent(orderId)}`;

  if (payment.providerName === 'mock') {
    await fetch(`/api/orders/${orderId}/confirm-mock-payment`, { method: 'POST' });
    return { kind: 'route', href: orderHref, notice: { tone: 'success', text: 'Payment captured (mock)' } };
  }

  if (payment.providerName === 'youpi' && payment.redirectUrl) {
    window.location.href = payment.redirectUrl;
    return { kind: 'redirected' };
  }

  if (payment.providerName === 'phonepe' && payment.redirectUrl) {
    // Iframe PayPage with full-redirect fallback; PhonePe returns via /api/payments/phonepe/return.
    const outcome = await openPhonePeCheckout({ tokenUrl: payment.redirectUrl, scriptUrl: payment.checkoutScriptUrl ?? undefined });
    if (outcome === 'REDIRECTED') return { kind: 'redirected' };
    // "Concluded" is not success — the status page asks the server.
    return { kind: 'route', href: statusHref };
  }

  if (payment.providerName === 'razorpay' && payment.publicKey && payment.providerOrderId) {
    const outcome = await openRazorpayCheckout({
      orderId,
      publicKey: payment.publicKey,
      providerOrderId: payment.providerOrderId,
      amount: payment.amount ?? 0,
      currency: payment.currency ?? 'INR',
      name: opts.merchantName,
      prefill: payment.prefill,
      callbackUrl: payment.callbackUrl,
    });
    switch (outcome.kind) {
      case 'PAID':
        return { kind: 'route', href: orderHref, notice: { tone: 'success', text: 'Payment received. Your order is confirmed.' } };
      case 'CONFIRMING':
        return { kind: 'route', href: statusHref };
      case 'CLOSED':
        return {
          kind: 'route',
          href: statusHref,
          notice: outcome.reason ? { tone: 'info', text: `That attempt didn’t go through. ${outcome.reason}` } : undefined,
        };
      case 'LOAD_FAILED':
        return {
          kind: 'route',
          href: orderHref,
          notice: { tone: 'error', text: 'The payment window didn’t load. Check your connection, then use “Pay now” on your order page.' },
        };
    }
  }

  return { kind: 'route', href: orderHref, notice: { tone: 'error', text: 'We couldn’t open the payment page. Use “Pay now” on your order page.' } };
}
