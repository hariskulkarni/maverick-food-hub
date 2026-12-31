import { z } from 'zod';
import type { PaymentProvider } from './index';
import { decimalToPaise } from '../pg/money';
import { razorpayRequest } from './razorpay-api';
import type { RazorpayOwner } from './razorpay-creds';

export const RAZORPAY_PROVIDER_NAME = 'razorpay';
/** Razorpay refuses orders below one rupee. */
export const RAZORPAY_MIN_PAISE = 100;
export const ONLINE_MIN_MESSAGE = 'Online payment needs an order of at least ₹1.';

const Order = z.object({ id: z.string().startsWith('order_'), amount: z.number().int(), currency: z.string() });

/**
 * Razorpay behind the shared provider seam. Only session opening uses it: payment outcomes come from
 * reconcileRazorpayPayment and refunds from server/razorpay/refunds.ts, both pinned to the payment's owner.
 */
export function razorpayProvider(owner: RazorpayOwner): PaymentProvider {
  return {
    name: RAZORPAY_PROVIDER_NAME,
    credentialOwnerId: owner.ownerId,
    gatewayKeyId: owner.creds.keyId,
    async createOrder(args) {
      const amount = decimalToPaise(args.amount);
      // Capture mode is left to the account's Dashboard setting: with manual capture, the reconciler captures.
      const order = Order.parse(
        await razorpayRequest<unknown>(owner.creds, 'POST', '/orders', {
          body: {
            amount,
            currency: args.currency,
            receipt: args.merchantOrderId,
            // Lets a webhook find our row even if this reply is lost. Ids only, never customer details.
            notes: { orderId: args.orderId, paymentId: args.merchantOrderId },
          },
        }),
      );
      if (order.amount !== amount || order.currency !== args.currency) throw new Error('Razorpay opened an order for a different amount');
      return {
        providerName: RAZORPAY_PROVIDER_NAME,
        providerOrderId: order.id,
        amount: args.amount,
        currency: args.currency,
        publicKey: owner.creds.keyId,
        raw: {},
      };
    },
    async verifyPayment() {
      return { ok: false, status: 'UNKNOWN', error: 'Razorpay payments are confirmed by reconcileRazorpayPayment' };
    },
    async refund() {
      return { ok: false, error: 'Razorpay refunds go through server/razorpay/refunds.ts' };
    },
  };
}
