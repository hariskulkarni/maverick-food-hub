/**
 * Razorpay webhook inbox: verify, store, answer 200, process afterwards. The per-minute job replays
 * whatever is left, so a crash or a gateway outage delays an event but never loses it.
 *
 * An event is a hint. Payments are re-read by reconcileRazorpayPayment and refunds are fetched again, both
 * with the account that took the payment. The account comes from the URL and an event can only touch
 * payments taken by that account.
 */
import crypto from 'node:crypto';
import { readBodyCapped } from '@/server/pg/webhook-auth';
import { Prisma } from '@prisma/client';
import { after } from 'next/server';
import { z } from 'zod';
import { prisma } from '../db';
import { log } from '../log';
import { backoffMs, newLeaseOwner } from '../pg/job-lease';
import { secretMatches } from '../http/secret-compare';
import { RazorpayApiError, razorpayRequest } from './razorpay-api';
import { RAZORPAY_PLATFORM_OWNER, razorpayOwnerById, resolveRazorpayForPayment, TEST_OWNER, type RazorpayOwner } from './razorpay-creds';
import { isLinkRow, reconcileRazorpayPayment } from './razorpay-reconcile';
import { handleRazorpayTestWebhook } from '../razorpay/test-mode';

const MAX_ATTEMPTS = 8; // about an hour with the shared backoff
const LEASE_MS = 2 * 60_000;
const MAX_BODY = 256 * 1024;

/** The only fields kept from a webhook: ids, amounts and states. No names, contacts, cards or UPI ids. */
const KEEP: Record<string, string[]> = {
  payment: ['id', 'order_id', 'status', 'amount', 'currency', 'error_code'],
  order: ['id', 'receipt', 'status'],
  payment_link: ['id', 'reference_id', 'status'],
  refund: ['id', 'payment_id', 'status', 'amount', 'currency', 'receipt'],
  dispute: ['id', 'payment_id', 'amount', 'amount_deducted', 'currency', 'reason_code', 'respond_by', 'status', 'phase', 'created_at'],
  settlement: ['id', 'status'],
};

const Wrapped = z.object({ entity: z.record(z.string(), z.unknown()) });
const Envelope = z.object({
  event: z.string().min(1).max(100),
  // Some events put plain values such as created_at next to the entities.
  payload: z
    .record(z.string(), z.unknown())
    .default({})
    .transform((p) => {
      const out: Partial<Record<string, z.infer<typeof Wrapped>>> = {};
      for (const [kind, v] of Object.entries(p)) {
        const e = Wrapped.safeParse(v);
        if (e.success) out[kind] = e.data;
      }
      return out;
    }),
});
type Entities = Partial<Record<string, Record<string, unknown>>>;

function trim(payload: z.infer<typeof Envelope>['payload']) {
  const out: Record<string, { entity: Record<string, unknown> }> = {};
  for (const [kind, fields] of Object.entries(KEEP)) {
    const e = payload[kind]?.entity;
    if (e) out[kind] = { entity: Object.fromEntries(fields.filter((f) => f in e).map((f) => [f, e[f]])) };
  }
  return out;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** Shared by the per-account URL and the old platform URL. */
export async function handleRazorpayWebhook(req: Request, ownerId: string): Promise<Response> {
  const raw = (await readBodyCapped(req, MAX_BODY))?.toString('utf8');
  if (raw === undefined) return Response.json({ error: 'Invalid signature' }, { status: 400 });
  const signature = req.headers.get('x-razorpay-signature');
  if (ownerId.startsWith(TEST_OWNER)) {
    const answered = await handleRazorpayTestWebhook(raw, signature, ownerId.slice(TEST_OWNER.length));
    if (answered) return answered; // otherwise it is about an order placed in test mode
  }
  const owner = signature ? await razorpayOwnerById(ownerId) : null;
  const signed = owner?.webhookSecrets.some((s) => secretMatches(signature, crypto.createHmac('sha256', s).update(raw).digest('hex')));
  // One answer for unknown account and bad signature: do not tell strangers which accounts exist.
  if (!signed) return Response.json({ error: 'Invalid signature' }, { status: 400 });

  let parsed: z.infer<typeof Envelope>;
  try {
    parsed = Envelope.parse(JSON.parse(raw));
  } catch {
    log.error({ ownerId }, 'razorpay webhook: signed body has an unexpected shape');
    return Response.json({ ok: true, ignored: true });
  }
  const { payload } = parsed;
  // Scoped by account, so one account cannot block another's event by sending its id first.
  const eventId = `rzp:${ownerId}:${req.headers.get('x-razorpay-event-id') ?? crypto.createHash('sha256').update(raw).digest('hex')}`;
  let id: string;
  let duplicate = false;
  try {
    ({ id } = await prisma.paymentWebhookEvent.create({
      data: {
        provider: 'razorpay',
        eventType: parsed.event,
        providerEventId: eventId,
        paymentId: str(payload.payment?.entity.id) ?? str(payload.refund?.entity.payment_id),
        orderId: str(payload.payment?.entity.order_id) ?? str(payload.order?.entity.id),
        restaurantId: ownerId,
        rawPayload: { event: parsed.event, payload: trim(payload) } as Prisma.InputJsonValue,
      },
      select: { id: true },
    }));
  } catch (e) {
    if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== 'P2002') throw e; // 500: Razorpay sends it again
    const seen = await prisma.paymentWebhookEvent.findUniqueOrThrow({ where: { providerEventId: eventId }, select: { id: true, processed: true } });
    if (seen.processed) return Response.json({ ok: true, deduped: true });
    id = seen.id;
    duplicate = true;
  }

  const run = () => runEvents({ id }).catch((e) => log.error({ eventId: id, err: (e as Error).message }, 'razorpay webhook: left for the job'));
  try {
    after(run);
  } catch {
    await run(); // no request scope to outlive (tests)
  }
  return Response.json({ ok: true, ...(duplicate ? { deduped: true } : {}) });
}

interface EventRow {
  id: string;
  eventType: string;
  restaurantId: string | null;
  rawPayload: Prisma.JsonValue;
  attempts: number;
}

async function claim(lease: string, id?: string): Promise<EventRow | null> {
  const which = id ? Prisma.sql`AND "id" = ${id}` : Prisma.sql`AND COALESCE("nextAttemptAt", "createdAt") <= timezone('utc', now())`;
  const rows = await prisma.$queryRaw<EventRow[]>`
    UPDATE "PaymentWebhookEvent" AS e
    SET "leaseOwner" = ${lease}, "leaseExpiresAt" = timezone('utc', now()) + ${LEASE_MS}::int * interval '1 millisecond', "attempts" = e."attempts" + 1
    WHERE e."id" IN (
      SELECT "id" FROM "PaymentWebhookEvent"
      WHERE "provider" = 'razorpay' AND "processed" = false AND "deadLetteredAt" IS NULL
        AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" < timezone('utc', now())) ${which}
      ORDER BY COALESCE("nextAttemptAt", "createdAt") LIMIT 1
      FOR UPDATE SKIP LOCKED)
    RETURNING e."id", e."eventType", e."restaurantId", e."rawPayload", e."attempts"`;
  return rows[0] ?? null;
}

/** Process one event by id, or everything due until the deadline. */
export async function runEvents(opts: { id?: string; deadline?: number }): Promise<{ processed: number; retried: number; deadLettered: number }> {
  const lease = newLeaseOwner('razorpay-inbox');
  const out = { processed: 0, retried: 0, deadLettered: 0 };
  do {
    const ev = await claim(lease, opts.id);
    if (!ev) break;
    let data: Prisma.PaymentWebhookEventUpdateManyMutationInput;
    try {
      const note = await processEvent(ev);
      data = { processed: true, processedAt: new Date(), error: note };
      out.processed++;
    } catch (e) {
      const error = (e as Error).message.slice(0, 500);
      const dead = ev.attempts >= MAX_ATTEMPTS;
      data = dead ? { deadLetteredAt: new Date(), error } : { nextAttemptAt: new Date(Date.now() + backoffMs(ev.attempts)), error };
      out[dead ? 'deadLettered' : 'retried']++;
      log[dead ? 'error' : 'warn']({ eventId: ev.id, type: ev.eventType, attempts: ev.attempts, err: error }, 'razorpay event not processed');
      if (dead) {
        const { alertOperators } = await import('../razorpay/shared');
        await alertOperators({
          ownerId: ev.restaurantId,
          kind: 'webhook.dead',
          entityId: ev.id,
          subject: `A Razorpay ${ev.eventType} event could not be processed`,
          body: `It was tried ${ev.attempts} times. Last problem: ${error}\nThe payment itself is still checked by the Razorpay job. Open the Razorpay payments screen and re-check the payment.`,
        });
      }
    }
    // Fenced on the lease: a worker that was overtaken cannot overwrite the new owner's result.
    await prisma.paymentWebhookEvent.updateMany({ where: { id: ev.id, leaseOwner: lease, processed: false }, data: { ...data, leaseOwner: null, leaseExpiresAt: null } });
  } while (!opts.id && Date.now() < (opts.deadline ?? 0));
  return out;
}

const CLAIMS_PAID = ['payment.captured', 'order.paid', 'payment_link.paid'];

/** Returns a note for events that need nothing from us. Throws to be tried again. */
async function processEvent(ev: EventRow): Promise<string | null> {
  const { payload } = Envelope.parse(ev.rawPayload);
  const e: Entities = Object.fromEntries(Object.entries(payload).map(([k, v]) => [k, v?.entity]));
  const type = ev.eventType;
  const relevant = /^(payment\.(authorized|captured|failed|pending)|payment\.dispute\..+|order\.paid|payment_link\.paid|refund\..+)$/.test(type);
  if (!relevant) return null;
  const owner = await razorpayOwnerById(ev.restaurantId ?? RAZORPAY_PLATFORM_OWNER);
  if (!owner) throw new Error('The Razorpay keys of this account cannot be read');

  if (type.startsWith('payment.dispute.')) {
    const { applyRazorpayDisputeEntity } = await import('../razorpay/disputes');
    await applyRazorpayDisputeEntity(owner.ownerId, e.dispute);
    return null;
  }

  const payment = await findPayment(owner, e);
  if (typeof payment === 'string') return payment;

  if (type.startsWith('refund.')) {
    // A refund can be announced before we heard of its payment.
    if (!payment.gatewayPaymentId) await reconcileRazorpayPayment(payment.id, 'webhook');
    const holder = await resolveRazorpayForPayment(payment);
    if (!holder) throw new Error('The Razorpay keys that took this payment cannot be used');
    const refund = await razorpayRequest<unknown>(holder.creds, 'GET', `/refunds/${str(e.refund?.id)}`);
    const { applyRazorpayRefundEntity } = await import('../razorpay/refunds');
    await applyRazorpayRefundEntity(owner.ownerId, refund);
    return null;
  }

  const { state } = await reconcileRazorpayPayment(payment.id, 'webhook');
  if (state === 'UNKNOWN') throw new Error('Razorpay could not confirm this payment yet');
  if (CLAIMS_PAID.includes(type) && state !== 'CAPTURED') throw new Error('Razorpay announced a payment that could not be matched to the order');
  return null;
}

const SELECT = { id: true, orderId: true, credentialOwnerId: true, gatewayKeyId: true, gatewayPaymentId: true, providerRef: true, gatewayLinkId: true, providerData: true } as const;
type Match = Prisma.PaymentGetPayload<{ select: typeof SELECT }>;

/** Our payment for these ids, or a note saying why there is none for this account. */
async function findPayment(owner: RazorpayOwner, e: Entities): Promise<Match | string> {
  const linkId = str(e.payment_link?.id);
  const orderId = str(e.payment?.order_id) ?? str(e.order?.id);
  const payId = str(e.payment?.id) ?? str(e.refund?.payment_id);
  const or: Prisma.PaymentWhereInput[] = [
    ...(payId ? [{ gatewayPaymentId: payId }] : []),
    ...(linkId ? [{ gatewayLinkId: linkId }] : []),
    ...(orderId ? [{ providerRef: orderId }] : []),
  ];
  const rows = or.length ? await prisma.payment.findMany({ where: { providerName: 'razorpay', OR: or }, select: SELECT, orderBy: { createdAt: 'asc' } }) : [];
  let found = rows.find((r) => r.gatewayPaymentId === payId) ?? rows[0];

  // The answer that named the link was lost, but the link carries our id.
  const reference = str(e.payment_link?.reference_id);
  if (!found && linkId && reference) {
    const row = await prisma.payment.findUnique({ where: { id: reference }, select: SELECT });
    if (row && !row.gatewayLinkId && isLinkRow(row)) found = row;
  }

  if (!found && orderId) {
    // Either the reply that opened this order was lost, or it is a sale outside Flavrly on the same account.
    let order: { id: string; notes?: unknown; receipt?: unknown };
    try {
      order = await razorpayRequest(owner.creds, 'GET', `/orders/${orderId}`);
    } catch (err) {
      if (err instanceof RazorpayApiError && err.definite) return 'Not a Flavrly payment';
      throw err;
    }
    const notes = (order.notes ?? {}) as Record<string, unknown>;
    // An order that Razorpay made for a payment link has the link's reference, our row's id, as its receipt.
    const receipt = str(order.receipt);
    const ours = str(notes.paymentId) ?? receipt;
    const row = ours ? await prisma.payment.findUnique({ where: { id: ours }, select: SELECT }) : null;
    if (row && isLinkRow(row) && row.credentialOwnerId === owner.ownerId) found = row;
    else if (row && row.orderId === notes.orderId && row.credentialOwnerId === owner.ownerId) {
      await prisma.payment.updateMany({ where: { id: row.id, providerName: 'razorpay', providerRef: null }, data: { providerRef: orderId } });
      found = await prisma.payment.findUniqueOrThrow({ where: { id: row.id }, select: SELECT });
    }
  }
  if (!found) return 'Not a Flavrly payment';
  const ownerId = found.credentialOwnerId ?? (await resolveRazorpayForPayment(found))?.ownerId;
  if (ownerId !== owner.ownerId) {
    log.error({ paymentId: found.id, ownerId: owner.ownerId }, 'razorpay event names a payment of another account, ignored');
    return 'Payment belongs to another account';
  }
  return found;
}
