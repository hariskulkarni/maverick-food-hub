/**
 * Cash-on-delivery bookkeeping for riders (P0-4).
 *
 * Lifecycle of a CodCollection row:
 *   - created PENDING_COLLECTION when a COD order gets a rider assignment
 *     (pool claim, batch accept, admin assign) — `ensureCodCollection`
 *   - moved to the new rider if the order is re-assigned before collection
 *   - COLLECTED with amountCollected = amountToCollect when the rider confirms
 *     delivery (`markCodCollectedOnDelivery`, called inside transitionOrder's
 *     DELIVERED transaction) — unless already settled digitally (collect-online
 *     marks it COLLECTED with ₹0 cash)
 *   - RECONCILED / WAIVED / MISMATCH by finance on /platform/cod
 *
 * All helpers take a transaction client and are idempotent.
 */
import { PaymentMethod, Prisma, type CodStatus } from '@prisma/client';
import { z } from 'zod';
import { RESTAURANT_HAS_CASH } from '@/lib/checkout-helpers';
import { OPEN_ASSIGNMENT } from './active-rider';
import { getPlatformSecurity, setPlatformSecurity } from './2fa';

/** Statuses where the rider still has to hand over cash. */
export const COD_CASH_HELD_STATUSES: CodStatus[] = ['COLLECTED', 'PARTIAL_COLLECTED', 'DEPOSIT_PENDING', 'MISMATCH'];

/** Money still in question. RECONCILED and WAIVED are final: settlement has already counted them. */
export const COD_OPEN_STATUSES: CodStatus[] = ['PENDING_COLLECTION', ...COD_CASH_HELD_STATUSES];

/** What finance sends with each action on a cash record. */
export const CodActionBody = z.object({
  amount: z.number({ error: 'Enter a number.' }).min(0, 'Enter 0 or more.').max(1_000_000, 'This is too large.').optional(),
  notes: z.string().optional(),
});

type CashRow = { status: CodStatus; amountToCollect: unknown; amountCollected: unknown };

/** Paid online at the door: the record is COLLECTED with no cash in it. */
export const paidAtDoor = (c: CashRow) => c.status === 'COLLECTED' && Number(c.amountCollected ?? 0) === 0;

/**
 * The cash of one record that the rider still has to hand over.
 * MISMATCH: amountCollected is what Flavrly received, so the rest is missing.
 * PARTIAL_COLLECTED: Flavrly has received nothing yet, so the whole amount due stays open.
 */
export function codCashOwed(c: CashRow): number {
  const due = Number(c.amountToCollect);
  const got = Number(c.amountCollected ?? 0);
  if (c.status === 'MISMATCH') return Math.max(0, due - got);
  if (c.status === 'PARTIAL_COLLECTED') return Math.max(due, got);
  return COD_CASH_HELD_STATUSES.includes(c.status) ? got : 0;
}

/** Finance changes a cash record, only while it is in one of `from`. Returns the 409 answer when it is not. */
export async function changeCod(
  db: Pick<Prisma.TransactionClient, 'codCollection'>,
  id: string,
  from: CodStatus[],
  data: Prisma.CodCollectionUncheckedUpdateInput,
) {
  try {
    return await db.codCollection.update({ where: { id, status: { in: from } }, data });
  } catch (e) {
    if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== 'P2025') throw e;
    const now = await db.codCollection.findUnique({ where: { id }, select: { status: true } });
    return new Response(
      now?.status === 'PENDING_COLLECTION'
        ? 'This cash is not collected yet. Use Mark cash collected first.'
        : 'This cash is already settled and cannot be changed. Refresh the page.',
      { status: 409 },
    );
  }
}

/**
 * What the rider was last told about the online payment of a cash order, kept as a sentence in CodCollection.notes.
 * CASH also means: from here on the rider counts as holding the cash, even before the delivery is confirmed.
 */
const RIDER_TOLD = {
  CASH: 'Rider told to take cash.',
  PAID: 'Rider told that the order is paid online.',
  UNSURE: 'Rider told that an online payment may still arrive.',
} as const;
export type RiderTold = keyof typeof RIDER_TOLD;

export const riderTold = (notes: string | null | undefined): RiderTold | null =>
  (Object.keys(RIDER_TOLD) as RiderTold[]).find((k) => notes?.includes(RIDER_TOLD[k])) ?? null;

/** The notes with this as the only thing the rider was told; null removes it. */
export function withRiderTold(notes: string | null | undefined, told: RiderTold | null): string | null {
  const rest = Object.values(RIDER_TOLD).reduce((s, t) => s.replace(t, ''), notes ?? '').replace(/ {2,}/g, ' ').trim();
  return [rest, told && RIDER_TOLD[told]].filter(Boolean).join(' ') || null;
}

/**
 * PAID: the rider's screen now says "paid". null: the rider opened a payment page (again), so an earlier
 * "take cash" no longer holds.
 */
export async function setRiderTold(db: Pick<Prisma.TransactionClient, 'codCollection'>, orderId: string, told: 'PAID' | null): Promise<void> {
  const cod = await db.codCollection.findUnique({ where: { orderId }, select: { id: true, notes: true } });
  const before = riderTold(cod?.notes);
  if (!cod || before === told || (told && before === 'CASH')) return;
  await db.codCollection.updateMany({ where: { id: cod.id, notes: cod.notes }, data: { notes: withRiderTold(cod.notes, told) } });
}

/**
 * Make sure a COD order has a CodCollection row pointing at `riderId`.
 * No-op for non-COD orders. If a row exists and is still PENDING_COLLECTION it
 * is re-pointed to the new rider (re-assignment); a row past collection is
 * never touched.
 */
export async function ensureCodCollection(
  tx: Prisma.TransactionClient,
  orderId: string,
  riderId: string,
): Promise<void> {
  const order = await tx.order.findUnique({
    where: { id: orderId },
    select: {
      paymentMethod: true,
      total: true,
      payments: { where: { method: PaymentMethod.COD }, select: { amount: true }, orderBy: { createdAt: 'desc' }, take: 1 },
    },
  });
  if (!order || order.paymentMethod !== PaymentMethod.COD) return;
  const existing = await tx.codCollection.findUnique({ where: { orderId }, select: { id: true, status: true, riderId: true, notes: true } });
  if (existing) {
    if (existing.status === 'PENDING_COLLECTION' && existing.riderId !== riderId) {
      await tx.codCollection.updateMany({
        where: { id: existing.id, status: 'PENDING_COLLECTION' },
        data: { riderId, notes: withRiderTold(existing.notes, null) }, // the new rider was told nothing yet
      });
    }
    return;
  }
  // The COD Payment row carries the final payable amount (after wallet /
  // loyalty / offers); fall back to the order total for legacy orders.
  const amount = order.payments[0]?.amount ?? order.total;
  await tx.codCollection.create({
    data: { orderId, riderId, amountToCollect: amount, status: 'PENDING_COLLECTION' },
  });
}

/** Rider handed over a COD order → the cash is now in their hands. */
export async function markCodCollectedOnDelivery(tx: Prisma.TransactionClient, orderId: string): Promise<void> {
  const cod = await tx.codCollection.findUnique({ where: { orderId }, select: { id: true, status: true, amountToCollect: true } });
  if (!cod || cod.status !== 'PENDING_COLLECTION') return;
  await tx.codCollection.updateMany({
    where: { id: cod.id, status: 'PENDING_COLLECTION' },
    data: { status: 'COLLECTED', amountCollected: cod.amountToCollect, collectedAt: new Date() },
  });
}

/**
 * Flavrly's cash the rider is holding (collected, not yet reconciled/deposited), missing amounts included.
 * A dedicated rider hands the cash to the restaurant, so they never hold any of Flavrly's. Cash of a test order is not real.
 */
export async function codCashInHand(
  db: Pick<Prisma.TransactionClient, 'codCollection'>,
  riderId: string,
): Promise<number> {
  const rows = await db.codCollection.findMany({
    where: { riderId, status: { in: COD_CASH_HELD_STATUSES }, rider: { riderType: { not: 'DEDICATED' } }, order: { isTest: false } },
    select: { status: true, amountToCollect: true, amountCollected: true },
  });
  return Math.round(rows.reduce((s, c) => s + codCashOwed(c), 0) * 100) / 100;
}

/**
 * Cash of these restaurants that their dedicated rider still holds, and whether a cash order is on the way now. As a
 * fleet rider they would owe it to Flavrly. Cash of any other restaurant was taken on as a fleet rider: Flavrly's.
 */
export async function restaurantCash(db: Pick<Prisma.TransactionClient, 'codCollection'>, riderId: string, restaurantIds: string[]) {
  const ours = { isTest: false, branch: { restaurantId: { in: restaurantIds } } };
  const rows = await db.codCollection.findMany({
    where: {
      riderId,
      OR: [
        { status: { in: COD_CASH_HELD_STATUSES }, order: ours },
        { status: 'PENDING_COLLECTION', order: { ...ours, assignment: { riderId, status: { in: OPEN_ASSIGNMENT } } } },
      ],
    },
    select: { id: true, status: true, amountToCollect: true, amountCollected: true, notes: true },
  });
  const held = rows.filter((c) => codCashOwed(c) > 0);
  return {
    delivering: rows.some((c) => c.status === 'PENDING_COLLECTION'),
    held,
    amount: Math.round(held.reduce((s, c) => s + codCashOwed(c), 0) * 100) / 100,
  };
}

/** The notes of a cash record that the restaurant now has. */
export const withRestaurantHasCash = (notes: string | null | undefined) => [notes, RESTAURANT_HAS_CASH].filter(Boolean).join(' ');

/** A dedicated rider's cash is not counted, so a rider who still holds Flavrly's cash may not become one. */
export const CASH_BEFORE_DEDICATED_ERROR = 'This rider still holds cash that belongs to Flavrly. Settle it on the Cash on delivery page first.';

/**
 * Most COD cash (₹) one fleet rider may carry before new COD orders are withheld.
 * Default 3000: a handful of typical orders, so a loss or theft stays small
 * while a rider can still work a shift between deposits. Prepaid orders are
 * never affected, nor are dedicated riders (their cash goes to the restaurant;
 * see checkRiderEligibility). Edited on /platform/rider-settings.
 */
export const DEFAULT_RIDER_COD_LIMIT = 3000;
export const RIDER_COD_LIMIT_BOUNDS = { min: 500, max: 50_000 } as const;

// Stored in the shared platform config blob, typed locally like the other rider settings.
type CodLimitConfig = { riderCodLimit?: number };

export async function getRiderCodLimit(): Promise<number> {
  const n = Number(((await getPlatformSecurity().catch(() => ({}))) as CodLimitConfig)?.riderCodLimit);
  return n >= RIDER_COD_LIMIT_BOUNDS.min && n <= RIDER_COD_LIMIT_BOUNDS.max ? n : DEFAULT_RIDER_COD_LIMIT;
}

export async function setRiderCodLimit(limit: number): Promise<void> {
  await setPlatformSecurity({ riderCodLimit: limit } as Parameters<typeof setPlatformSecurity>[0]);
}

/**
 * May this rider take a COD order worth `amount`? Counts cash in hand plus cash
 * still to be collected on orders the rider holds now. A rider carrying nothing
 * may always take one order, so a single large order is never undeliverable.
 * shortcut: checked before the claim transaction, two simultaneous claims can
 * pass together; move inside the transaction if riders are seen going over.
 */
export async function codLimitAllows(
  db: Pick<Prisma.TransactionClient, 'codCollection'>,
  riderId: string,
  amount: number,
  orderId?: string,
): Promise<{ ok: boolean; outstanding: number; limit: number }> {
  const [limit, held, pending] = await Promise.all([
    getRiderCodLimit(),
    codCashInHand(db, riderId),
    db.codCollection.aggregate({
      where: {
        riderId,
        status: 'PENDING_COLLECTION',
        orderId: orderId ? { not: orderId } : undefined,
        order: { isTest: false, assignment: { riderId, status: { in: ['PENDING', 'ACCEPTED', 'PICKED_UP'] } } },
      },
      _sum: { amountToCollect: true },
    }),
  ]);
  const outstanding = Math.round((held + Number(pending._sum.amountToCollect ?? 0)) * 100) / 100;
  return { ok: outstanding === 0 || outstanding + amount <= limit, outstanding, limit };
}
