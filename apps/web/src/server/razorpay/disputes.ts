/**
 * Razorpay disputes, mirrored for the operators. They are answered in the Razorpay Dashboard; a missed
 * respond_by is an automatic loss, so every open dispute raises one alert as soon as it is seen.
 * Money is read from amount_deducted, never guessed from the status.
 */
import { z } from 'zod';
import { prisma } from '../db';
import { log } from '../log';
import { razorpayRequest } from '../payments/razorpay-api';
import { listRazorpayOwners } from '../payments/razorpay-creds';
import { alertOperators, ownedPayment } from './shared';

export const DISPUTE_FINAL = ['won', 'lost', 'closed'];

const Entity = z.object({
  id: z.string().min(1),
  payment_id: z.string().min(1),
  amount: z.number().int(),
  amount_deducted: z.number().int().nullish(),
  currency: z.string().nullish(),
  reason_code: z.string().nullish(),
  respond_by: z.number().nullish(),
  status: z.string().min(1),
  phase: z.string().nullish(),
  created_at: z.number(),
});

/** Store an entity already fetched from Razorpay. Final disputes never reopen. */
export async function saveRazorpayDispute(owner: string, entity: unknown): Promise<void> {
  const e = Entity.parse(entity);
  const payment = await ownedPayment(owner, e.payment_id);
  const facts = {
    amountPaise: e.amount,
    amountDeductedPaise: e.amount_deducted ?? 0,
    currency: e.currency ?? 'INR',
    phase: e.phase ?? 'unknown',
    status: e.status,
    reasonCode: e.reason_code ?? null,
    respondBy: e.respond_by ? new Date(e.respond_by * 1000) : null,
    ...(payment ? { paymentId: payment.id, orderId: payment.orderId } : {}),
  };
  const mine = { id: e.id, credentialOwnerId: owner };
  await prisma.razorpayDispute.createMany({
    data: [{ ...mine, ...facts, gatewayPaymentId: e.payment_id, createdAt: new Date(e.created_at * 1000) }],
    skipDuplicates: true,
  });
  // Razorpay sent it back for more evidence: that is a new deadline, so alert again.
  if (e.status === 'open') await prisma.razorpayDispute.updateMany({ where: { ...mine, status: 'under_review' }, data: { alertedAt: null } });
  await prisma.razorpayDispute.updateMany({
    where: DISPUTE_FINAL.includes(e.status) ? mine : { ...mine, status: { notIn: DISPUTE_FINAL } },
    data: facts,
  });

  // `lost` without an earlier alert means money left before anyone heard of it.
  const claimed = await prisma.razorpayDispute.updateMany({
    where: { ...mine, alertedAt: null, status: { in: ['open', 'lost'] } },
    data: { alertedAt: new Date() },
  });
  if (!claimed.count) return;
  const order = payment && (await prisma.order.findUnique({ where: { id: payment.orderId }, select: { code: true } }));
  const deadline = facts.respondBy?.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
  const lost = e.status === 'lost';
  const sent = await alertOperators({
    ownerId: owner,
    kind: 'dispute',
    entityId: e.id,
    waitForPush: true,
    subject: lost ? `Razorpay dispute lost: ${e.id}` : `Razorpay dispute needs an answer${deadline ? ` by ${deadline} IST` : ''}`,
    body: [
      `Dispute ${e.id} for ₹${(e.amount / 100).toFixed(2)}${order ? ` on order ${order.code}` : ` on payment ${e.payment_id}`}.`,
      `Reason: ${e.reason_code ?? 'not given'}. Stage: ${facts.phase}.`,
      lost
        ? `₹${(facts.amountDeductedPaise / 100).toFixed(2)} was deducted.`
        : 'Accept it or send evidence in the Razorpay Dashboard before the deadline. No answer counts as a loss.',
    ].join('\n'),
  });
  // Nobody was reached: free the claim so the daily run tries again.
  if (!sent) await prisma.razorpayDispute.updateMany({ where: mine, data: { alertedAt: null } });
}

/** Any of the six dispute events. The payload is an old snapshot and carries no version, so ask for the current state. */
export async function applyRazorpayDisputeEntity(owner: string, entity: unknown): Promise<void> {
  const { id } = Entity.parse(entity);
  let current = entity;
  try {
    const creds = (await listRazorpayOwners()).find((o) => o.ownerId === owner)?.creds;
    if (creds) current = await razorpayRequest<unknown>(creds, 'GET', `/disputes/${encodeURIComponent(id)}`);
  } catch (e) {
    log.warn({ disputeId: id, err: (e as Error).message }, 'razorpay dispute: using the event snapshot, the daily run will correct it');
  }
  await saveRazorpayDispute(owner, current);
}
