/**
 * Razorpay Standard Checkout launcher (browser only). The one place checkout.js is opened.
 *
 * Nothing here decides that an order is unpaid. After Razorpay reports success the signature goes to
 * POST /api/payments/verify; if that answers anything but "ok" the outcome is CONFIRMING, and closing
 * the window sends the caller to the status page too, because a UPI payment can finish after the
 * customer closes it. The server, webhook and reconciler own the truth.
 */
import { brand } from './brand';

interface RazorpayInstance {
  open: () => void;
  on: (event: 'payment.failed', cb: (r: { error?: { description?: string } }) => void) => void;
}
type RazorpayCtor = new (options: Record<string, unknown>) => RazorpayInstance;

const SCRIPT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';
const LOAD_TIMEOUT_MS = 15_000;
const VERIFY_TIMEOUT_MS = 12_000;
// Below the 30-minute unpaid-order sweep, so the window closes before the order does.
const CHECKOUT_TIMEOUT_S = 15 * 60;

let loading: Promise<RazorpayCtor | null> | null = null;

/** Load checkout.js once. Safe to call early to warm it up; a failed load can be tried again. */
export function loadRazorpay(): Promise<RazorpayCtor | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  const w = window as unknown as { Razorpay?: RazorpayCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  loading ??= new Promise<RazorpayCtor | null>((resolve) => {
    const el = document.createElement('script');
    const finish = () => {
      clearTimeout(timer);
      if (!w.Razorpay) {
        el.remove();
        loading = null;
      }
      resolve(w.Razorpay ?? null);
    };
    const timer = setTimeout(finish, LOAD_TIMEOUT_MS);
    el.src = SCRIPT_SRC;
    el.async = true;
    el.onload = finish;
    el.onerror = finish;
    document.body.appendChild(el);
  });
  return loading;
}

/** Browsers Razorpay lists as unable to show its popup, plus Android WebViews ("; wv)"). */
export function needsRedirectCheckout(userAgent: string): boolean {
  return /Instagram|FBAN|FBAV|FB_IAB|Messenger|Opera|OPR\/|OPiOS|OPT\/|UCBrowser|UCWEB|; wv\)/i.test(userAgent);
}

export type RazorpayOutcome =
  | { kind: 'PAID' }
  /** Razorpay took the payment but our server has not confirmed it yet. */
  | { kind: 'CONFIRMING' }
  /** The window was closed. `reason` is set when an attempt inside it was declined. */
  | { kind: 'CLOSED'; reason?: string }
  | { kind: 'LOAD_FAILED' };

export interface RazorpayCheckoutArgs {
  orderId: string;
  publicKey: string;
  providerOrderId: string;
  amount: number;
  currency: string;
  name: string;
  prefill?: { name?: string; email?: string; contact?: string };
  callbackUrl?: string;
  /** Phone order: the payment proof is checked with the secret of the link, not with a sign-in. */
  payToken?: string;
  /** Test Mode screen: who checks the payment proof instead of the order API. True when the payment is confirmed. */
  confirm?: (r: { paymentId: string; signature: string }) => Promise<boolean>;
}

interface SuccessResponse {
  razorpay_order_id?: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

async function verify(args: RazorpayCheckoutArgs, resp: SuccessResponse): Promise<RazorpayOutcome> {
  try {
    const request = args.confirm ? args.confirm({ paymentId: resp.razorpay_payment_id, signature: resp.razorpay_signature }) : fetch(args.payToken ? '/api/pay/verify' : '/api/payments/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(args.payToken ? { t: args.payToken } : { orderId: args.orderId }),
        providerOrderId: resp.razorpay_order_id ?? args.providerOrderId,
        providerPaymentId: resp.razorpay_payment_id,
        signature: resp.razorpay_signature,
      }),
    }).then(async (r) => r.ok && ((await r.json()) as { ok?: boolean }).ok === true);
    // A slow network must not leave the customer on a blank page: the status page keeps checking.
    const paid = await Promise.race([request, new Promise<false>((r) => setTimeout(() => r(false), VERIFY_TIMEOUT_MS))]);
    return { kind: paid ? 'PAID' : 'CONFIRMING' };
  } catch {
    return { kind: 'CONFIRMING' };
  }
}

/**
 * Open the checkout window. In redirect mode Razorpay navigates to `callbackUrl` itself, so the promise
 * settles only if the customer closes the window first.
 */
export async function openRazorpayCheckout(args: RazorpayCheckoutArgs): Promise<RazorpayOutcome> {
  const RZ = await loadRazorpay();
  if (!RZ) return { kind: 'LOAD_FAILED' };
  const redirect = Boolean(args.callbackUrl) && needsRedirectCheckout(navigator.userAgent);
  return new Promise<RazorpayOutcome>((resolve) => {
    let succeeded = false;
    let reason: string | undefined;
    try {
      const rzp = new RZ({
        key: args.publicKey,
        order_id: args.providerOrderId,
        amount: Math.round(args.amount * 100),
        currency: args.currency,
        name: args.name,
        description: args.confirm ? 'Test payment' : 'Food order',
        image: `${brand.url}/icon-512.png`,
        prefill: args.prefill,
        ...(redirect
          ? { callback_url: args.callbackUrl, redirect: true }
          : {
              handler: (resp: SuccessResponse) => {
                succeeded = true;
                void verify(args, resp).then(resolve);
              },
            }),
        // Razorpay's test UPI ids have to be typed in, and customers' checkout hides that box.
        config: args.confirm ? undefined : {
          display: {
            blocks: { upi: { name: 'Pay by UPI', instruments: [{ method: 'upi', flows: ['intent', 'qr'] }] } },
            sequence: ['block.upi'],
            hide: [{ method: 'upi', flows: ['collect'] }],
            preferences: { show_default_blocks: true },
          },
        },
        retry: { enabled: true },
        timeout: CHECKOUT_TIMEOUT_S,
        modal: {
          confirm_close: true,
          ondismiss: () => {
            if (!succeeded) resolve({ kind: 'CLOSED', reason });
          },
        },
        theme: { color: '#f23e5c' },
      });
      // Razorpay offers its own retry inside the window, so a decline only matters if they then close it.
      rzp.on('payment.failed', (r) => {
        reason = r.error?.description || 'The payment was declined.';
      });
      rzp.open();
    } catch {
      resolve({ kind: 'LOAD_FAILED' });
    }
  });
}
