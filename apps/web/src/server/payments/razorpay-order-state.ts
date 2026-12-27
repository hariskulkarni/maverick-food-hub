import { PaymentStatus } from '@prisma/client';
import { prisma } from '../db';
import { CLOSED_STATUSES, reconcileRazorpayPayment } from './razorpay-reconcile';

export type RazorpayOrderState = 'PAID' | 'CONFIRMING' | 'UNPAID' | 'REFUNDING';

/** What to tell the customer about an order's money, asking Razorpay about every attempt still open. */
export async function razorpayOrderState(orderId: string, source: string): Promise<RazorpayOrderState> {
  const load = () => prisma.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true, payments: true } });
  const settled = (o: Awaited<ReturnType<typeof load>>): RazorpayOrderState | null => {
    const paid = o.payments.some((p) => p.status === PaymentStatus.CAPTURED && !p.extraCapturedAt);
    if (paid && !CLOSED_STATUSES.includes(o.status)) return 'PAID';
    return paid || o.payments.some((p) => p.extraCapturedAt || p.status === PaymentStatus.REFUNDED) ? 'REFUNDING' : null;
  };
  const order = await load();
  const known = settled(order);
  if (known) return known;
  const states = [];
  for (const p of order.payments) if (p.providerName === 'razorpay') states.push((await reconcileRazorpayPayment(p.id, source)).state);
  return settled(await load()) ?? (states.some((s) => s !== 'UNPAID') ? 'CONFIRMING' : 'UNPAID');
}
