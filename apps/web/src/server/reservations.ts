/**
 * Dine-in reservation engine.
 *
 * Owns the availability + booking logic for table reservations:
 *   - findAvailableTables: which tables can host a party at a slot (capacity +
 *     no time-overlap with an existing live booking).
 *   - createReservation: book a specific table, snapshotting the restaurant's
 *     current deposit + discount %.
 *   - confirm / cancel / seat / complete / noShow lifecycle helpers.
 *
 * Double-booking prevention: two reservations conflict when they're on the
 * SAME table and their [start, start+duration) windows intersect. CONFIRMED and
 * SEATED block, and so does PENDING for as long as its deposit can still be paid;
 * CANCELLED / NO_SHOW / COMPLETED free the slot. The create path locks the
 * branch's tables and re-checks availability inside a transaction, so two
 * concurrent bookings can't both grab the same table.
 */

import { addDaysToKey, istDayKey, istTodayKey } from '@/lib/ist';
import { istClock } from '@/lib/ist-time';
import { prisma } from './db';
import { fmtTime, isOpenThroughout, type OperatingHoursRow } from './operating-hours';
import { ReservationStatus, Prisma } from '@prisma/client';
import { changed } from './changes';

const RSV_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no ambiguous chars

function genReservationCode(): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += RSV_ALPHABET[Math.floor(Math.random() * RSV_ALPHABET.length)];
  return `RSV-${s}`;
}

/** Statuses of a booking that is not over yet. */
const LIVE_STATUSES: ReservationStatus[] = [
  ReservationStatus.PENDING,
  ReservationStatus.CONFIRMED,
  ReservationStatus.SEATED,
];

/** An online deposit can be paid for 15 minutes (phonepe.ts); after a little slack the table is free again. */
const DEPOSIT_HOLD_MS = 20 * 60_000;
export const MAX_DAYS_AHEAD = 90;
const MAX_UPCOMING_PER_CUSTOMER = 3;

/** The bookings that block their table: all live ones, except a deposit that was never paid in time. */
const holdsTable = (): Prisma.ReservationWhereInput => ({
  OR: [
    { status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.SEATED] } },
    { status: ReservationStatus.PENDING, depositPaid: true },
    { status: ReservationStatus.PENDING, createdAt: { gt: new Date(Date.now() - DEPOSIT_HOLD_MS) } },
  ],
});

/** Bookings of one branch are made one after the other, so two cannot take the same table. */
const lockTables = (tx: Prisma.TransactionClient, branchId: string) =>
  tx.$queryRaw`SELECT "id" FROM "RestaurantTable" WHERE "branchId" = ${branchId} ORDER BY "id" FOR NO KEY UPDATE`;

async function tableTaken(tx: Prisma.TransactionClient, b: { tableId: string; reservedAt: Date; durationMin: number }, exceptId?: string) {
  const held = await tx.reservation.findMany({
    where: { tableId: b.tableId, id: { not: exceptId }, ...holdsTable() },
    select: { reservedAt: true, durationMin: true },
  });
  return held.some((r) => reservationsOverlap(b.reservedAt.getTime(), b.durationMin, r.reservedAt.getTime(), r.durationMin));
}

/** Why a table cannot be booked at this time, or null. */
export function bookingTimeProblem(hours: OperatingHoursRow[], start: Date, durationMin: number, now = new Date()): string | null {
  if (start <= now) return 'Reservation time must be in the future';
  if (istDayKey(start) > addDaysToKey(istTodayKey(now), MAX_DAYS_AHEAD)) return `Tables can be booked up to ${MAX_DAYS_AHEAD} days ahead.`;
  if (isOpenThroughout(hours, start, new Date(start.getTime() + durationMin * 60_000))) return null;
  const day = hours.find((h) => h.dayOfWeek === istClock(start).dayOfWeek);
  if (!day || (day.openMin === 0 && day.closeMin === 0)) return 'The restaurant is closed on that day. Please choose another day.';
  return `The restaurant is open from ${fmtTime(day.openMin)} to ${fmtTime(day.closeMin % 1440)} that day, and a table is held for ${durationMin} minutes. Please choose another time.`;
}

/**
 * Do two reservation windows on the SAME table collide?
 *
 * Each window is [start, start + durationMin). Two half-open intervals overlap
 * iff aStart < bEnd AND bStart < aEnd. Back-to-back bookings (one ends exactly
 * when the next begins) do NOT collide — that's the half-open boundary working
 * as intended (a table freed at 8:00 can be re-seated at 8:00).
 *
 * Pure + side-effect-free so it's unit-testable in isolation; both
 * findAvailableTables and the createReservation commit-time re-check call it.
 */
export function reservationsOverlap(
  aStartMs: number,
  aDurationMin: number,
  bStartMs: number,
  bDurationMin: number
): boolean {
  const aEnd = aStartMs + aDurationMin * 60_000;
  const bEnd = bStartMs + bDurationMin * 60_000;
  return aStartMs < bEnd && bStartMs < aEnd;
}

export interface AvailabilityQuery {
  branchId: string;
  partySize: number;
  reservedAt: Date;
  durationMin: number;
}

export interface AvailableTable {
  id: string;
  name: string;
  capacity: number;
}

/**
 * Tables at the branch that can host `partySize` at `reservedAt` for
 * `durationMin`, with no overlapping live reservation. Returned smallest-
 * capacity-first so the booking engine can prefer the tightest fit (keeps big
 * tables free for big parties).
 */
export async function findAvailableTables(q: AvailabilityQuery): Promise<AvailableTable[]> {
  const start = q.reservedAt;
  const end = new Date(start.getTime() + q.durationMin * 60_000);

  // Candidate tables: active + big enough for the party.
  const tables = await prisma.restaurantTable.findMany({
    where: { branchId: q.branchId, isActive: true, capacity: { gte: q.partySize } },
    orderBy: [{ capacity: 'asc' }, { sortOrder: 'asc' }],
  });
  if (tables.length === 0) return [];

  // All reservations holding those tables that could overlap the requested
  // window. Overlap test: existing.start < requestedEnd AND requestedStart <
  // existing.end. We can't express "start + durationMin" in a Prisma filter
  // directly, so we over-fetch by a coarse time bound, then filter in JS.
  const tableIds = tables.map((t) => t.id);
  const live = await prisma.reservation.findMany({
    where: {
      tableId: { in: tableIds },
      reservedAt: { gte: new Date(start.getTime() - 24 * 60 * 60_000), lt: end },
      ...holdsTable(),
    },
    select: { tableId: true, reservedAt: true, durationMin: true },
  });

  const conflicted = new Set<string>();
  for (const r of live) {
    if (reservationsOverlap(start.getTime(), q.durationMin, r.reservedAt.getTime(), r.durationMin)) {
      conflicted.add(r.tableId);
    }
  }

  return tables
    .filter((t) => !conflicted.has(t.id))
    .map((t) => ({ id: t.id, name: t.name, capacity: t.capacity }));
}

export interface CreateReservationInput {
  branchId: string;
  customerId: string;
  tableId: string;
  partySize: number;
  reservedAt: Date;
  customerNotes?: string;
}

/**
 * Book a specific table. Re-validates capacity + availability inside a
 * transaction (the table must still be free at commit time). Snapshots the
 * restaurant's current deposit + discount %. Returns the created reservation
 * (status PENDING — deposit not yet paid).
 */
export async function createReservation(input: CreateReservationInput) {
  const branch = await prisma.branch.findUniqueOrThrow({
    where: { id: input.branchId },
    include: { hours: true, restaurant: { select: { dineInEnabled: true, reservationDeposit: true, reservationDiscountPct: true, reservationDurationMin: true } } },
  });
  if (!branch.restaurant.dineInEnabled) {
    throw new Error('This restaurant is not accepting dine-in reservations');
  }
  const durationMin = branch.restaurant.reservationDurationMin;
  const problem = bookingTimeProblem(branch.hours, input.reservedAt, durationMin);
  if (problem) throw new Error(problem);

  const made = await prisma.$transaction(async (tx) => {
    await lockTables(tx, input.branchId);
    const upcoming = await tx.reservation.count({
      where: { branchId: input.branchId, customerId: input.customerId, reservedAt: { gt: new Date() }, ...holdsTable() },
    });
    if (upcoming >= MAX_UPCOMING_PER_CUSTOMER) {
      throw new Error(`You already have ${upcoming} table bookings here. Cancel one of them first, or call the restaurant.`);
    }
    const table = await tx.restaurantTable.findUnique({ where: { id: input.tableId } });
    if (!table || table.branchId !== input.branchId || !table.isActive) {
      throw new Error('Selected table is not available');
    }
    if (table.capacity < input.partySize) {
      throw new Error(`Table seats ${table.capacity}; party of ${input.partySize} is too large`);
    }
    // Re-check overlap at commit time.
    if (await tableTaken(tx, { ...input, durationMin })) {
      throw new Error('That table was just booked for an overlapping time — pick another slot or table');
    }

    return tx.reservation.create({
      data: {
        code: genReservationCode(),
        branchId: input.branchId,
        customerId: input.customerId,
        tableId: input.tableId,
        partySize: input.partySize,
        reservedAt: input.reservedAt,
        durationMin,
        status: ReservationStatus.PENDING,
        depositAmount: branch.restaurant.reservationDeposit as Prisma.Decimal,
        discountPct: branch.restaurant.reservationDiscountPct,
        customerNotes: input.customerNotes,
      },
    });
  });
  changed('bookings', { branchId: input.branchId });
  return made;
}

/**
 * Confirm a reservation (PENDING → CONFIRMED): the table is held.
 *
 * Confirming alone says nothing about money. Only `paid: true` (a verified online
 * payment) marks the deposit collected; without it the deposit stays as it is, so
 * the dine-in deposit credit never covers money that did not come.
 */
export async function confirmReservation(
  id: string,
  depositPaymentRef?: string,
  opts: { paid?: boolean } = {}
) {
  const result = await prisma.$transaction(async (tx) => {
    const { branchId } = await tx.reservation.findUniqueOrThrow({ where: { id }, select: { branchId: true } });
    await lockTables(tx, branchId);
    const before = await tx.reservation.findUniqueOrThrow({ where: { id } });
    const paid = opts.paid ? { depositPaid: true } : {};
    // The deposit came so late that the table went to someone else. Keep the payment on record: the guest is owed it.
    const lost = before.status === ReservationStatus.PENDING && (await tableTaken(tx, before, id));
    if (lost && !opts.paid) throw new Error('Another booking has this table at that time.');
    // Checked in the write itself, so a cancellation at the same moment is not undone.
    const { count } = await tx.reservation.updateMany({
      where: { id, status: { in: [ReservationStatus.PENDING, ReservationStatus.CONFIRMED] } },
      data: lost
        ? { status: ReservationStatus.CANCELLED, cancelledBy: 'system', cancelReason: 'Paid after the table was given to another guest. Return the deposit.', depositPaymentRef, ...paid }
        : { status: ReservationStatus.CONFIRMED, depositPaymentRef, ...paid },
    });
    return { lost, count, row: await tx.reservation.findUniqueOrThrow({ where: { id } }) };
  });
  changed('bookings', { branchId: result.row.branchId });
  if (!result.count) throw new Error(`Reservation cannot be confirmed from status ${result.row.status}`);
  if (result.lost) throw new Error('Your payment came after this table was given to another guest. Please ask the restaurant to return your deposit.');
  return result.row;
}

/** Staff took the deposit themselves, for example in cash. */
export async function markDepositReceived(id: string, ref = 'staff') {
  const { count } = await prisma.reservation.updateMany({
    where: { id, status: { in: LIVE_STATUSES }, depositPaid: false, depositAmount: { gt: 0 } },
    data: { depositPaid: true, depositPaymentRef: ref },
  });
  if (!count) throw new Error('This booking has no deposit left to receive');
  return prisma.reservation.findUniqueOrThrow({ where: { id } });
}

/**
 * Record the gateway order id for an online deposit awaiting capture. Stored on
 * the still-PENDING reservation so the confirm-deposit endpoint can verify a
 * Razorpay payment against the exact order it created.
 */
export async function attachDepositOrder(id: string, providerOrderId: string) {
  return prisma.reservation.update({
    where: { id },
    data: { depositProviderOrderId: providerOrderId },
  });
}

/** Fetch the stored gateway order id for a reservation's pending deposit. */
export async function getDepositOrderId(id: string): Promise<string | null> {
  const r = await prisma.reservation.findUnique({
    where: { id },
    select: { depositProviderOrderId: true },
  });
  return r?.depositProviderOrderId ?? null;
}

export async function cancelReservation(id: string, by: string, reason?: string) {
  // Checked in the write itself, so a second cancel cannot overwrite the first one's reason.
  const { count } = await prisma.reservation.updateMany({
    where: { id, status: { in: LIVE_STATUSES } },
    data: { status: ReservationStatus.CANCELLED, cancelledBy: by, cancelReason: reason ?? null },
  });
  const r = await prisma.reservation.findUniqueOrThrow({ where: { id } });
  changed('bookings', { branchId: r.branchId });
  if (!count) throw new Error(`Reservation cannot be cancelled from status ${r.status}`);
  return r;
}

/** A guest cancels their own booking. An unpaid online deposit is left alone: it ends by itself, and the payment may be on its way. */
export async function cancelOwnReservation(id: string, customerId: string) {
  const { count } = await prisma.reservation.updateMany({
    where: { id, customerId, status: ReservationStatus.CONFIRMED, reservedAt: { gt: new Date() }, order: { is: null } },
    data: { status: ReservationStatus.CANCELLED, cancelledBy: customerId, cancelReason: 'Cancelled by the guest' },
  });
  if (!count) throw new Error('This booking can no longer be cancelled here. Please call the restaurant.');
  const row = await prisma.reservation.findUnique({ where: { id }, select: { branchId: true } });
  changed('bookings', { branchId: row?.branchId });
}

/** One step of a booking's life, checked in the write itself. */
async function move(id: string, from: ReservationStatus[], to: ReservationStatus) {
  const { count } = await prisma.reservation.updateMany({ where: { id, status: { in: from } }, data: { status: to } });
  const r = await prisma.reservation.findUniqueOrThrow({ where: { id } });
  changed('bookings', { branchId: r.branchId });
  if (!count) throw new Error(`This booking is ${r.status}, so that is not possible. Refresh the page.`);
  return r;
}

const NOT_SEATED = [ReservationStatus.PENDING, ReservationStatus.CONFIRMED];
export const markReservationSeated = (id: string) => move(id, NOT_SEATED, ReservationStatus.SEATED);
export const markReservationCompleted = (id: string) => move(id, [ReservationStatus.SEATED], ReservationStatus.COMPLETED);
export const markReservationNoShow = (id: string) => move(id, NOT_SEATED, ReservationStatus.NO_SHOW);
