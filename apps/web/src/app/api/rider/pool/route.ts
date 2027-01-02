/**
 * GET /api/rider/pool
 * Returns orders that are READY and not yet claimed by any rider,
 * across the entire platform. Optional ?lat=&lng= for distance ranking.
 */
import { NextRequest } from 'next/server';
import { auth, riderForbidden } from '@/server/rider-auth';
import { prisma } from '@/server/db';
import { computeBasePayout } from '@/server/payouts';
import { filterOrdersForRider, resolveDedicatedGroup } from '@/server/rider-sourcing';
import { inPreferredZone, onBreak } from '@/server/rider-preferences';
import { RiderType, FulfillmentType } from '@prisma/client';
import { releasedPreReadyOrderIds, PRE_READY_STATUSES } from '@/server/dispatch/jit';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (session?.user.role !== 'RIDER') return riderForbidden();
  // Need riderType + dedicatedRestaurantId so the dispatch engine can decide
  // which orders this rider is actually eligible for.
  const profile = await prisma.riderProfile.findUnique({
    where: { userId: session.user.id },
    select: {
      id: true,
      approvedAt: true,
      offersPaused: true,
      preferences: { select: { breakMode: true, breakUntil: true, preferredZones: true } },
      riderType: true,
      dedicatedRestaurantId: true,
      user: { select: { isTestAccount: true } },
    }
  });
  if (!profile || !profile.approvedAt) return new Response('Rider not approved', { status: 403 });
  // Location-integrity: a rider whose offers are paused (flagged for fraud
  // review, auto-pause setting on) sees an empty pool — they cannot claim
  // anyway (checkRiderEligibility), so don't surface orders they can't take.
  if (profile.offersPaused || onBreak(profile.preferences)) return Response.json([]);
  const isTestAccount = profile.user.isTestAccount;

  // Widen a DEDICATED rider's eligibility to their whole group (parent +
  // children): a rider dedicated to any restaurant in a group sees orders from
  // every restaurant in it. Solo restaurants resolve to just their own id.
  const groupProfile = await resolveDedicatedGroup({
    id: profile.id,
    riderType: profile.riderType,
    dedicatedRestaurantId: profile.dedicatedRestaurantId,
    isTestAccount,
  });

  // Fetch all candidate READY + unassigned orders WITH the restaurant's
  // dispatch policy included, then filter to this rider's eligible subset.
  // (We over-fetch a little and trim in app code so the dispatch rules live
  // in exactly one place — see rider-sourcing.ts.)
  // JIT (platform setting): DELIVERY orders still in the kitchen join the pool
  // once the JIT sweep released them; `foodReady:false` tells the app.
  const jitIds = await releasedPreReadyOrderIds();
  const candidates = await prisma.order.findMany({
    where: {
      assignment: null,
      fulfillmentType: FulfillmentType.DELIVERY, // pickup and dine-in orders are READY too
      // Test isolation (rider-sourcing.testIsolationAllows): a test rider only
      // sees test-customer orders and a real rider never does. Filtered here
      // too so test orders can't crowd real ones out of the 60-row window.
      customer: { isTestAccount },
      OR: [
        { status: 'READY' },
        ...(jitIds.length ? [{ id: { in: jitIds }, status: { in: PRE_READY_STATUSES } }] : []),
      ],
    },
    // P0-3: only the test flag of the customer — the pool DTO never exposes the customer.
    include: { branch: { include: { restaurant: true } }, address: true, items: true, customer: { select: { isTestAccount: true } } },
    orderBy: { readyAt: 'asc' },
    take: 60
  });
  const favoured = (o: (typeof candidates)[number]) =>
    inPreferredZone(profile.preferences?.preferredZones, [o.branch.name, o.branch.line1, o.branch.city, o.branch.postalCode, o.address?.city, o.address?.postalCode]);
  const orders = filterOrdersForRider(groupProfile, candidates)
    .sort((a, b) => Number(favoured(b)) - Number(favoured(a))) // stable: oldest first within each half
    .slice(0, 30);
  const dedicatedIds = groupProfile.dedicatedGroupRestaurantIds ?? [];

  const out = await Promise.all(orders.map(async (o) => {
    // Tag each item so the native app can badge dedicated vs. fleet work.
    // It's "DEDICATED" when this rider is claiming it as one of their group's
    // own dedicated riders (any restaurant in their group); otherwise fleet.
    const dispatchTag: 'DEDICATED' | 'FLEET' =
      profile.riderType === RiderType.DEDICATED &&
      dedicatedIds.includes(o.branch.restaurant.id)
        ? 'DEDICATED'
        : 'FLEET';
    const payout = await computeBasePayout(o.id, { riderId: profile.id }); // the amount a claim fixes
    return {
      orderId: o.id,
      code: o.code,
      restaurant: o.branch.restaurant.name,
      branch: o.branch.name,
      branchAddress: [o.branch.line1, o.branch.city].filter(Boolean).join(', ') || null,
      branchLoc: o.branch.latitude && o.branch.longitude ? { lat: o.branch.latitude, lng: o.branch.longitude } : null,
      // Area only: the door address goes to the one rider who claims the order.
      delivery: o.address ? { line: `${o.address.city} ${o.address.postalCode}`.trim(), lat: null, lng: null } : null,
      itemSummary: o.items.map((i) => `${i.quantity}× ${i.name}`).join(', '),
      total: Number(o.total),
      payout: payout.payout,
      distanceKm: payout.distanceKm,
      readyAt: o.readyAt,
      foodReady: o.status === 'READY',
      dispatchTag
    };
  }));
  return Response.json(out);
}
