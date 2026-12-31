/**
 * "Take cash instead" on a cash order whose customer may also pay online at the door. The rider is told to take cash
 * only when no payment page is open and nothing was paid. Used by the rider's button and again by the deliver route,
 * so an app without the button gets the same answers.
 */
import { PaymentStatus, type Payment, type Prisma } from '@prisma/client';
import { money } from '@/lib/utils';
import { prisma } from '../db';
import { lockOrderStatus } from '../rider-assignment-release';
import { riderTold, withRiderTold } from '../rider-cod';
import { closePaymentLinks, OPENING_MS } from './razorpay-link';
import { MONEY_IN, reconcileRazorpayPayment } from './razorpay-reconcile';
import { reconcilePhonePePayment, settleCashOrder } from './reconcile';

/**
 *   CASH    nobody can pay online any more: take the cash
 *   PAID    the customer paid online: take no cash
 *   BOTH    the rider has the cash and the customer paid online too
 *   UNSURE  a payment may still arrive: the gateway did not answer, or a payment is on its way
 *   GONE    the order is no longer this rider's
 */
export type CashAnswer = 'CASH' | 'PAID' | 'BOTH' | 'UNSURE' | 'GONE';

/** A second tap sooner than this may be the app repeating a request whose answer was lost. */
const READ_MS = 5_000;

const onlinePayments = (db: Pick<Prisma.TransactionClient, 'payment'>, orderId: string) =>
  db.payment.findMany({ where: { orderId, providerName: { in: ['razorpay', 'phonepe'] } } });

/** Asks the gateways about every online payment of the order. True when none is paid, on its way or unknown. */
async function nothingComing(orderId: string): Promise<boolean> {
  let clear = true;
  for (const p of await onlinePayments(prisma, orderId)) {
    if (MONEY_IN.includes(p.status)) return false;
    if (p.providerName === 'phonepe') {
      if ((await reconcilePhonePePayment(p.id)).status !== PaymentStatus.FAILED) clear = false;
      continue;
    }
    const { state } = await reconcileRazorpayPayment(p.id, 'cash');
    // A page that is known to be closed stays closed while Razorpay cannot be reached.
    if (state !== 'UNPAID' && !(state === 'UNKNOWN' && p.status === PaymentStatus.FAILED)) clear = false;
  }
  return clear;
}

/** Can still be paid, as far as our own row knows. */
const isOpen = (p: Payment) =>
  p.status === PaymentStatus.AUTHORIZED ||
  // A Razorpay row without a page: being opened right now, or its page was never shown to anybody.
  (p.status === PaymentStatus.PENDING && (p.providerName !== 'razorpay' || !!p.gatewayLinkId || Date.now() - p.createdAt.getTime() < OPENING_MS));

/**
 * `confirming`: the rider is confirming the delivery. `go` then says whether it may happen now; false means the rider
 * must read the message first and confirm again.
 */
export async function takeCashInstead(orderId: string, riderId: string, confirming = false): Promise<{ answer: CashAnswer; go: boolean; message: string }> {
  const { total } = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, select: { total: true } });
  const reply = (answer: CashAnswer, go: boolean) => ({ answer, go, message: MESSAGES[answer](money(total, { decimal: true })) });
  if (!(await onlinePayments(prisma, orderId)).length) return reply('CASH', true);

  // Everything that asks a gateway happens before the lock below.
  let clear = await nothingComing(orderId);
  if (clear) clear = (await closePaymentLinks(orderId, async () => { clear = await nothingComing(orderId); })) && clear;

  const { answer, go, paid } = await prisma.$transaction(
    async (tx): Promise<{ answer: CashAnswer; go: boolean; paid?: Payment }> => {
      await lockOrderStatus(tx, orderId); // Razorpay captures, new Razorpay pages, reassignment and delivery take it too
      const assignment = await tx.riderAssignment.findUnique({ where: { orderId }, select: { riderId: true } });
      if (assignment?.riderId !== riderId) return { answer: 'GONE', go: false };
      const rows = await onlinePayments(tx, orderId);
      const cod = await tx.codCollection.findUnique({ where: { orderId } });
      const paid = rows.find((p) => MONEY_IN.includes(p.status));
      const told = riderTold(cod?.notes);
      const hasCash = cod?.status === 'PENDING_COLLECTION' ? told === 'CASH' : Number(cod?.amountCollected ?? 0) > 0;
      const answer = paid ? (hasCash ? 'BOTH' : 'PAID') : clear && !rows.some(isOpen) ? 'CASH' : 'UNSURE';
      // Without a cash record nothing can be remembered, so the rider is not stopped.
      if (!cod || hasCash) return { answer, go: true, paid };

      const read = told === answer && Date.now() - cod.updatedAt.getTime() >= READ_MS;
      // Confirming after the warning means the rider has the cash: from now on a late payment cannot erase it.
      const tell = answer === 'UNSURE' && confirming && read ? 'CASH' : (answer as 'CASH' | 'PAID' | 'UNSURE');
      if (tell !== told) {
        const saved = await tx.codCollection.updateMany({ where: { id: cod.id, status: cod.status, notes: cod.notes }, data: { notes: withRiderTold(cod.notes, tell) } });
        // A payment was settled in this very moment: the rider's next tap gets the new answer.
        if (!saved.count) return { answer: paid ? 'PAID' : 'UNSURE', go: false, paid };
      }
      return { answer, go: answer === 'CASH' || read, paid };
    },
    { isolationLevel: 'ReadCommitted' }, // reads after the lock must see what the previous holder committed
  );
  if (paid) await settleCashOrder(paid, paid.providerName === 'phonepe' ? 'PhonePe' : 'Razorpay');
  return reply(answer, go);
}

const MESSAGES: Record<CashAnswer, (amount: string) => string> = {
  CASH: (amount) => `The customer can no longer pay online. Take ${amount} in cash, then confirm the delivery.`,
  PAID: (amount) =>
    `The customer has already paid ${amount} online. Do not take cash. If you took cash, give it back now, then tap Confirm delivery again. If you cannot give it back, message support first.`,
  BOTH: () => 'The customer also paid online. Keep the cash you took and confirm the delivery. Flavrly will arrange the refund.',
  UNSURE: () =>
    'We could not make sure that the payment page is closed, so the customer may still pay on it. Ask the customer to check their UPI or bank app. If the money has left their account, do not take cash: wait, or message support. If it has not, take cash, ask them not to pay on that page, and tap Confirm delivery.',
  GONE: () => 'This delivery is no longer assigned to you.',
};
