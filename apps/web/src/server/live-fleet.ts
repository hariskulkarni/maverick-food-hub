/**
 * Live fleet snapshot — the one query behind the first paint of /platform/live
 * and /admin/live and the 4 s poll (GET /api/platform/riders/live).
 *
 * Who is on the map:
 *   - platform scope: every rider flagged online, plus any rider still working
 *     an active order even if the online flag dropped (a delivery in progress
 *     must never disappear from ops). A suspended rider is there only for
 *     such an order, labelled SUSPENDED and not counted.
 *   - branch scope (restaurant admin): riders with a live assignment on one of
 *     the given branches.
 * Each rider carries the real GPS-fix time, a "signal lost" flag and the leg
 * they are on (see lib/live-fleet.ts).
 *
 * Online riders with no stored GPS fix cannot be plotted; they are returned in
 * `waiting` so ops still see them (and why: GPS off / never sent a fix).
 * Pre-launch test riders are included with a "TEST" label and `isTest`, so the
 * team can watch them during testing; the fleet numbers never count them.
 *
 * Phone status and GPS accuracy are for platform staff: the branch scope never
 * even reads them, so they cannot reach a restaurant's response.
 */
import { ACTIVE_USER } from './active-rider';
import { prisma } from './db';
import { resolveGroupContext } from './group-scope';
import { loadDeviceHealth } from './rider-insights/devices';
import { RIDER_INSIGHTS_RETENTION_DAYS } from './rider-insights/retention';
import { staffCustomerName } from '@/lib/phone-order';
import { deriveRiderLive, isLiveAssignment, isStale, type FleetRider, type LastKnownRider, type LatLng, type WaitingRider } from '@/lib/live-fleet';

const LIVE_ASSIGNMENT = ['PENDING', 'ACCEPTED', 'PICKED_UP'] as const;

export interface CustomerPin { id: string; name?: string; lat: number; lng: number }

export interface FleetSnapshot {
  riders: FleetRider[];
  /** Drop points of every order a rider on the map is working. */
  customers: CustomerPin[];
  /** Online riders with no GPS fix to plot yet. */
  waiting: WaitingRider[];
}

/** Map label: test and suspended riders are visibly marked so nobody mistakes them for fleet. */
export function fleetName(name: string | null | undefined, isTest: boolean, suspended = false): string {
  const base = name?.trim() || 'Rider';
  if (suspended) return `SUSPENDED · ${base}`;
  return isTest ? `TEST · ${base}` : base;
}

export async function loadFleetSnapshot(opts: { branchIds?: string[] } = {}): Promise<FleetSnapshot> {
  const now = Date.now();
  const branchScoped = Array.isArray(opts.branchIds);
  const assignmentWhere = {
    status: { in: [...LIVE_ASSIGNMENT] },
    ...(branchScoped ? { order: { branchId: { in: opts.branchIds! } } } : {}),
  };

  const profiles = await prisma.riderProfile.findMany({
    where: branchScoped
      ? { assignments: { some: assignmentWhere } }
      : { OR: [{ isOnline: true, user: ACTIVE_USER }, { assignments: { some: assignmentWhere } }] },
    select: {
      id: true,
      isOnline: true,
      currentLat: true,
      currentLng: true,
      updatedAt: true,
      user: { select: { name: true, isTestAccount: true, suspendedAt: true } },
      assignments: {
        where: assignmentWhere,
        orderBy: { assignedAt: 'desc' },
        select: {
          status: true,
          assignedAt: true,
          order: {
            select: {
              id: true,
              status: true,
              source: true,
              phoneOrder: { select: { callerName: true } },
              customer: { select: { name: true } },
              branch: { select: { latitude: true, longitude: true } },
              address: { select: { latitude: true, longitude: true } },
            },
          },
        },
      },
    },
  });

  const ids = profiles.map((p) => p.id);
  const [heartbeats, devices] = await Promise.all([
    ids.length
      ? prisma.riderHeartbeat.findMany({
          where: { riderId: { in: ids } },
          select: { riderId: true, lastSeenAt: true, lastLocationAt: true, gpsEnabled: true, lastAccuracyM: !branchScoped },
        })
      : [],
    branchScoped || !ids.length ? null : loadDeviceHealth(ids),
  ]);
  const hbById = new Map(heartbeats.map((h) => [h.riderId, h]));

  const riders: FleetRider[] = [];
  const customers: CustomerPin[] = [];
  const waiting: WaitingRider[] = [];
  for (const p of profiles) {
    // A rider only matched through an assignment whose order has since closed
    // (delivered / cancelled) is not working anything — keep them off the map
    // unless they are genuinely online.
    const working = p.assignments.some(isLiveAssignment);
    if (!working && (branchScoped || !p.isOnline)) continue;
    const isTest = Boolean(p.user?.isTestAccount);
    const suspended = Boolean(p.user?.suspendedAt);
    const hb = hbById.get(p.id) ?? null;
    const live = deriveRiderLive(
      {
        id: p.id,
        name: fleetName(p.user?.name, isTest, suspended),
        isTest,
        suspended,
        currentLat: p.currentLat,
        currentLng: p.currentLng,
        updatedAt: p.updatedAt,
        heartbeat: hb,
        assignments: p.assignments,
      },
      now,
    );
    if (!live) {
      if (suspended) continue; // not online; live ops has the alert for the order
      // Online but nothing to plot — list them instead of dropping them.
      const seen = hb?.lastSeenAt ?? null;
      waiting.push({
        riderId: p.id,
        name: fleetName(p.user?.name, isTest),
        seenAt: seen ? seen.toISOString() : undefined,
        stale: isStale(seen, now),
        gpsEnabled: hb?.gpsEnabled ?? null,
        ...(isTest ? { isTest: true } : {}),
        ...(devices ? { device: devices.get(p.id) ?? null } : {}),
      });
      continue;
    }
    riders.push(devices ? { ...live, device: devices.get(p.id) ?? null } : live);
    for (const a of p.assignments) {
      if (!isLiveAssignment(a)) continue;
      const drop: LatLng | null =
        a.order.address?.latitude != null && a.order.address?.longitude != null
          ? { lat: Number(a.order.address.latitude), lng: Number(a.order.address.longitude) }
          : null;
      if (drop) {
        customers.push({ id: a.order.id, name: staffCustomerName(a.order) ?? 'Customer', ...drop });
      }
    }
  }
  return { riders, customers, waiting };
}

/** An older place says nothing about where a rider is. Same as the GPS history we keep. */
const LAST_KNOWN_MS = RIDER_INSIGHTS_RETENTION_DAYS.breadcrumbs * 86_400_000;

/** Where riders who are off duty were at their last GPS fix, which is always from on duty. Platform staff only. */
export async function loadLastKnown(): Promise<LastKnownRider[]> {
  const riders = await prisma.riderProfile.findMany({
    where: { isOnline: false, approvedAt: { not: null }, user: ACTIVE_USER, currentLat: { not: null }, currentLng: { not: null } },
    select: { id: true, currentLat: true, currentLng: true, user: { select: { name: true, isTestAccount: true } } },
  });
  const fixes = await prisma.riderHeartbeat.findMany({
    where: { riderId: { in: riders.map((r) => r.id) }, lastLocationAt: { gte: new Date(Date.now() - LAST_KNOWN_MS) } },
    select: { riderId: true, lastLocationAt: true },
  });
  const at = new Map(fixes.map((f) => [f.riderId, f.lastLocationAt!.toISOString()]));
  return riders.flatMap((r) => {
    const fix = at.get(r.id);
    return fix ? [{ riderId: r.id, name: fleetName(r.user.name, r.user.isTestAccount), lat: r.currentLat!, lng: r.currentLng!, at: fix }] : [];
  });
}

/** Active delivery zones that have an area. `branchIds` limits it to those branches; leave it out only for platform staff. */
export async function loadZoneOutlines(branchIds?: string[]) {
  return prisma.deliveryZone.findMany({
    where: { isActive: true, type: { not: 'PINCODE' }, ...(branchIds ? { branchId: { in: branchIds } } : { branch: { isActive: true } }) },
    select: { id: true, name: true, branchId: true, type: true, polygon: true, centerLat: true, centerLng: true, radiusKm: true },
  });
}

/**
 * Branches a restaurant admin's live map covers: every active branch of the
 * active restaurant, or of the whole group when it is a group parent (riders
 * are shared across the group). Used by /admin/live and its poll so both scope
 * identically.
 */
export async function adminFleetBranches(restaurantId: string) {
  const group = await resolveGroupContext(restaurantId);
  const restaurantIds = group.restaurantIds.length ? group.restaurantIds : [restaurantId];
  const branches = await prisma.branch.findMany({
    where: { restaurantId: { in: restaurantIds }, isActive: true },
    select: { id: true, name: true, latitude: true, longitude: true, restaurant: { select: { name: true } } },
  });
  return { isGroup: group.isGroup, branches };
}

type FleetBranches = Awaited<ReturnType<typeof adminFleetBranches>>;

/** Branch pins of a restaurant's live map. In a group each carries its restaurant's name, so the parent can tell them apart. */
export const adminBranchPins = ({ isGroup, branches }: FleetBranches) =>
  branches
    .filter((b) => b.latitude != null && b.longitude != null)
    .map((b) => ({ id: b.id, name: isGroup && b.restaurant?.name ? `${b.restaurant.name} — ${b.name}` : b.name, lat: b.latitude!, lng: b.longitude! }));

/** Branch pins of the platform's live map: every active branch with a place. */
export async function platformBranchPins() {
  const branches = await prisma.branch.findMany({
    where: { isActive: true, latitude: { not: null }, longitude: { not: null } },
    select: { id: true, name: true, latitude: true, longitude: true },
  });
  return branches.map((b) => ({ id: b.id, name: b.name, lat: b.latitude!, lng: b.longitude! }));
}
