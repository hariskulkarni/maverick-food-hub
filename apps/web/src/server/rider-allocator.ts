/**
 * Rider allocator: scores online riders by distance + current load + rating.
 * With the road engine on, the nearest few are compared by road time instead of
 * straight-line distance; without it the order is the straight-line one.
 */

import { ACTIVE_USER } from './active-rider';
import { prisma } from './db';
import { haversineKm } from '@/lib/utils';
import { engineConfigured, engineMatrix } from './geo/engine';
import { EST_MIN_PER_KM } from './geo/plan';
import { AssignmentStatus, OrderEventSource, OrderStatus, Prisma, RiderType } from '@prisma/client';
import { publish } from './realtime';
import { riderCanClaimOrder, resolveDedicatedGroup } from './rider-sourcing';
import { checkRiderEligibility, type IneligibleCode } from './rider-eligibility';
import { computeBasePayout } from './payouts';
import { ensureCodCollection } from './rider-cod';
import { recordOrderEvent } from './dispatch/events';
import { sendAssignmentPush, sendOrderLostPush } from './rider-push';
import { lockOrderStatus } from './rider-assignment-release';
import { inPreferredZone, notOnBreak } from './rider-preferences';

export interface RiderScore {
  riderId: string;
  riderName: string;
  /** Null while the rider's position is unknown. */
  distanceKm: number | null;
  currentLoad: number;
  rating: number;
  score: number;
  /** Orders the rider is willing to carry at once. */
  maxOrders: number;
}

/** A preferred zone counts as being this much closer. */
const ZONE_BONUS_KM = 2;
/** Without a position a rider ranks as if this far away: behind everybody we can place. */
const UNKNOWN_KM = 1000;

export type RiderScorer = (input: {
  rider: { id: string; lat: number | null; lng: number | null; load: number; rating: number };
  branch: { lat: number | null; lng: number | null };
  delivery: { lat: number | null; lng: number | null };
}) => number;

export const defaultScorer: RiderScorer = ({ rider, branch, delivery }) => {
  let dist = UNKNOWN_KM;
  if (rider.lat != null && rider.lng != null && branch.lat != null && branch.lng != null) {
    dist = haversineKm({ lat: rider.lat, lng: rider.lng }, { lat: branch.lat, lng: branch.lng });
  }
  // lower is better; weight load × 2km, rating reduces score (0..0.5km nudge)
  return dist + rider.load * 2 + (5 - rider.rating) * 0.5;
};

/**
 * Thrown by `assignRider` when the order or rider is not eligible. Carries an
 * HTTP status so the admin route can return it instead of a 500.
 */
export class RiderAssignError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message);
    this.name = 'RiderAssignError';
  }
}

/** checkRiderEligibility speaks to the rider. Here restaurant staff read it. */
const STAFF_MESSAGE: Partial<Record<IneligibleCode, string>> = {
  on_break: 'This rider is on a break. Choose another rider.',
  kyc_incomplete: 'This rider’s documents are missing or have expired. Choose another rider.',
  agreement_required: 'This rider has not accepted the rider agreement yet. Choose another rider.',
  at_capacity: 'This rider already has as many deliveries as allowed. Choose another rider.',
  cod_limit: 'This rider already holds too much cash from orders. Choose another rider.',
};

export async function suggestRiders(orderId: string, scorer: RiderScorer = defaultScorer): Promise<RiderScore[]> {
  const order = await prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { branch: { include: { restaurant: true } }, address: true, customer: { select: { isTestAccount: true } } }
  });
  // P1-10: candidates are every online, approved, active rider the restaurant's
  // dispatch policy allows — fleet riders have no branchId, so filtering on the
  // order's branch hid them entirely. Home-branch riders are still included.
  const riders = await prisma.riderProfile.findMany({
    where: {
      isOnline: true,
      approvedAt: { not: null },
      user: ACTIVE_USER,
      ...notOnBreak(),
      OR: [
        { branchId: order.branchId },
        { riderType: RiderType.FLEET },
        { riderType: RiderType.DEDICATED, dedicatedRestaurantId: { not: null } }
      ]
    },
    include: { user: { select: { name: true, phone: true, isTestAccount: true } }, preferences: { select: { preferredZones: true, maxBatchSize: true } } },
    take: 200
  });
  const allowed: typeof riders = [];
  for (const r of riders) {
    const group = await resolveDedicatedGroup({
      id: r.id,
      riderType: r.riderType,
      dedicatedRestaurantId: r.dedicatedRestaurantId,
      isTestAccount: r.user.isTestAccount,
    });
    // Admin picks may skip the DEDICATED_FIRST fleet wait (see assignRider).
    if (riderCanClaimOrder(group, { ...order, readyAt: new Date(0) })) allowed.push(r);
  }
  const branchLoc = { lat: order.branch.latitude, lng: order.branch.longitude };
  const delivery = order.address ? { lat: order.address.latitude, lng: order.address.longitude } : branchLoc;

  const places = [order.branch.name, order.branch.line1, order.branch.city, order.branch.postalCode, order.address?.line1, order.address?.line2, order.address?.landmark, order.address?.city, order.address?.postalCode];

  const ranked = allowed
    .map((r) => {
      const score = scorer({
        rider: { id: r.id, lat: r.currentLat, lng: r.currentLng, load: r.currentLoad, rating: r.rating },
        branch: branchLoc,
        delivery
      });
      const distance = r.currentLat != null && r.currentLng != null && branchLoc.lat != null && branchLoc.lng != null
        ? haversineKm({ lat: r.currentLat, lng: r.currentLng }, { lat: branchLoc.lat as number, lng: branchLoc.lng as number })
        : null;
      return {
        riderId: r.id,
        riderName: r.user.name ?? r.user.phone ?? r.id,
        distanceKm: distance == null ? null : Math.round(distance * 10) / 10,
        currentLoad: r.currentLoad,
        rating: r.rating,
        score: inPreferredZone(r.preferences?.preferredZones, places) ? score - ZONE_BONUS_KM : score,
        maxOrders: r.preferences?.maxBatchSize ?? Infinity
      } satisfies RiderScore;
    })
    .sort((a, b) => a.score - b.score);
  return branchLoc.lat != null && branchLoc.lng != null
    ? byRoadTime(ranked, new Map(allowed.map((r) => [r.id, { lat: r.currentLat, lng: r.currentLng }])), { lat: branchLoc.lat, lng: branchLoc.lng })
    : ranked;
}

const SHORTLIST = 5;

/**
 * Re-orders the best few by road time to the restaurant, in one engine call.
 * Everybody else keeps their place, and so does the whole list when the engine does not answer.
 */
export async function byRoadTime(
  ranked: RiderScore[],
  at: Map<string, { lat: number | null; lng: number | null }>,
  branch: { lat: number; lng: number }
): Promise<RiderScore[]> {
  if (!engineConfigured()) return ranked;
  const short = ranked.flatMap((r, slot) => {
    const p = at.get(r.riderId);
    return p?.lat != null && p.lng != null ? [{ r, slot, from: { lat: p.lat, lng: p.lng } }] : [];
  }).slice(0, SHORTLIST);
  if (short.length < 2) return ranked;
  try {
    const { min } = await engineMatrix(short.map((s) => s.from), [branch]);
    const out = [...ranked];
    short
      // The straight-line part of the score, swapped for the road time in the same unit.
      .map(({ r, from }, i) => ({ ...r, score: r.score - haversineKm(from, branch) + min[i]![0]! / EST_MIN_PER_KM }))
      .sort((a, b) => a.score - b.score)
      .forEach((r, i) => { out[short[i]!.slot] = r; });
    return out;
  } catch {
    return ranked;
  }
}

/** Reasons that concern the order, not the candidate: trying the next rider cannot help. */
const ORDER_LEVEL_CODES = new Set(['order_state', 'picked_up', 'conflict']);

/** Assign the best-scored rider who passes every rule; null when nobody does. */
export async function autoAssign(
  orderId: string,
  opts: AssignOpts & { excludeRiderIds?: string[] } = {},
): Promise<{ riderId: string } | null> {
  const { excludeRiderIds = [], ...assignOpts } = opts;
  for (const c of await suggestRiders(orderId)) {
    if (excludeRiderIds.includes(c.riderId) || c.currentLoad >= c.maxOrders) continue;
    try {
      await assignRider(orderId, c.riderId, assignOpts);
      return { riderId: c.riderId };
    } catch (e) {
      if (!(e instanceof RiderAssignError) || ORDER_LEVEL_CODES.has(e.code)) throw e;
    }
  }
  return null;
}

export interface AssignOpts {
  /** Who is assigning, for the order event log. Default ADMIN. */
  source?: OrderEventSource;
  actorId?: string | null;
  /** Event-log label. Default "assign". */
  via?: string;
  /** Ops only: hand over an order the current rider has already picked up. */
  allowInFlight?: boolean;
  /** Replace the current assignment only while it is still unaccepted. */
  onlyIfUnaccepted?: boolean;
}

const IN_FLIGHT_STATUSES: OrderStatus[] = [
  OrderStatus.RIDER_ASSIGNED,
  OrderStatus.RIDER_REACHED_RESTAURANT,
  OrderStatus.PICKED_UP,
  OrderStatus.OUT_FOR_DELIVERY,
  OrderStatus.RIDER_REACHED_CUSTOMER,
];

/**
 * Admin/dispatcher assignment (P1-10).
 *   - order must be ACCEPTED/PREPARING/READY and not already picked up
 *     (`allowInFlight` lifts this for an ops hand-over on the road);
 *   - the rider must pass `checkRiderEligibility` (approved, active account,
 *     online, dispatch policy — fleet fallback wait waived for an explicit
 *     admin pick — KYC, concurrent-order cap);
 *   - re-assigning from another rider frees that rider's load slot in the same
 *     transaction (single winner on the previous assignment's status);
 *   - the payout is computed for the new rider (previously ₹0), and a COD
 *     order's CodCollection follows the rider.
 * Throws RiderAssignError with an HTTP status on any rule violation.
 */
export async function assignRider(orderId: string, riderId: string, opts: AssignOpts = {}) {
  const order = await prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { assignment: true, branch: { include: { restaurant: true } }, customer: { select: { isTestAccount: true } } }
  });
  const eligibleStatuses: OrderStatus[] = [
    OrderStatus.ACCEPTED, OrderStatus.PREPARING, OrderStatus.READY, ...(opts.allowInFlight ? IN_FLIGHT_STATUSES : []),
  ];
  if (!eligibleStatuses.includes(order.status)) {
    throw new RiderAssignError('Order is not eligible for rider assignment', 409, 'order_state');
  }
  const prev = order.assignment;
  if (opts.onlyIfUnaccepted && prev?.status !== AssignmentStatus.PENDING) {
    throw new RiderAssignError('The rider has already responded to this order.', 409, 'conflict');
  }
  if (prev && prev.status === AssignmentStatus.PICKED_UP && !opts.allowInFlight) {
    throw new RiderAssignError('The current rider already has the food — reassignment is not possible.', 409, 'picked_up');
  }
  const prevActive =
    prev && (prev.status === AssignmentStatus.PENDING || prev.status === AssignmentStatus.ACCEPTED || prev.status === AssignmentStatus.PICKED_UP);
  if (prevActive && prev.riderId === riderId) return prev; // already theirs

  const eligible = await checkRiderEligibility(riderId, order, { requireOnline: true, ignoreFleetFallbackWindow: true });
  if (!eligible.ok) throw new RiderAssignError(STAFF_MESSAGE[eligible.code] ?? eligible.message, eligible.status, eligible.code);

  const payout = await computeBasePayout(orderId, { riderId });
  // Riders who chose auto-accept skip the "accept it" step.
  const autoAccept = !!(await prisma.riderPreferences.findUnique({ where: { riderId }, select: { autoAccept: true } }))?.autoAccept;
  const answer = { status: autoAccept ? AssignmentStatus.ACCEPTED : AssignmentStatus.PENDING, acceptedAt: autoAccept ? new Date() : null };
  const earnings = {
    baseEarningsAmt: new Prisma.Decimal(payout.baseAmount),
    bonusAmt: new Prisma.Decimal(+(payout.payout - payout.baseAmount).toFixed(2)),
    earningsAmt: new Prisma.Decimal(payout.payout),
    tipAmt: new Prisma.Decimal(0)
  };

  const a = await prisma.$transaction(async (tx) => {
    // Staff may have delivered or cancelled the order since we read it.
    if (!eligibleStatuses.includes(await lockOrderStatus(tx, orderId))) {
      throw new RiderAssignError('The order changed while assigning — refresh and try again.', 409, 'conflict');
    }
    let assn;
    if (prev) {
      // Single winner: only replace the row in the state we validated.
      const swapped = await tx.riderAssignment.updateMany({
        where: { id: prev.id, status: prev.status },
        data: {
          riderId,
          ...answer,
          assignedAt: new Date(),
          claimedAt: null,
          pickedUpAt: null,
          deliveredAt: null,
          deliveryOtpAttempts: 0,
          notes: null,
          ...earnings
        }
      });
      if (swapped.count === 0) throw new RiderAssignError('The order changed while assigning — refresh and try again.', 409, 'conflict');
      if (prevActive) {
        await tx.riderProfile.updateMany({
          where: { id: prev.riderId, currentLoad: { gt: 0 } },
          data: { currentLoad: { decrement: 1 } }
        });
      }
      assn = await tx.riderAssignment.findUniqueOrThrow({ where: { id: prev.id } });
    } else {
      assn = await tx.riderAssignment.create({
        data: { orderId, riderId, ...answer, ...earnings }
      });
    }
    await tx.riderProfile.update({ where: { id: riderId }, data: { currentLoad: { increment: 1 } } });
    await ensureCodCollection(tx, orderId, riderId);
    return assn;
  });
  if (prevActive && prev) {
    publish(`rider:${prev.riderId}`, { kind: 'status', orderId, status: order.status, at: new Date().toISOString() });
    void sendOrderLostPush(prev.riderId, orderId, order.code, 'reassigned');
  }
  publish(`rider:${riderId}`, { kind: 'assigned', orderId, riderId });
  publish(`order:${orderId}`, { kind: 'assigned', orderId, riderId });
  await recordOrderEvent({
    orderId,
    type: 'ASSIGNED',
    source: opts.source ?? 'ADMIN',
    actorId: opts.actorId ?? null,
    riderId,
    meta: { via: opts.via ?? 'assign', ...(autoAccept ? { autoAccepted: true } : {}), ...(prev ? { previousRiderId: prev.riderId } : {}) },
  });
  sendAssignmentPush(riderId, orderId, autoAccept).catch(() => {});
  return a;
}
