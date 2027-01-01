/**
 * GET /api/delivery/eta/[orderId]: when the order should arrive. Best effort, and never used for a fee.
 *
 *   - A rider with a GPS fix: their stops in the best order, up to this door. Before pickup that
 *     goes by the restaurant, and waits there for the food.
 *   - While the food is cooking: never earlier than the kitchen's own ready time.
 *   - Otherwise: cooking time plus the ride from the restaurant, counted from the assignment or the order.
 *   - Nothing to go on: a null ETA, so the client can show "—".
 *
 * Worked out once a minute for each order, however many people are watching.
 */
import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { auth } from '@/server/auth';
import { userCanAccessRestaurant } from '@/server/tenancy';
import { keys, wrap } from '@/server/cache';
import { HANDOVER_MIN, orderStops, planRoute, roadLine } from '@/server/geo/plan';
import { riderJobs } from '@/server/geo/rider-jobs';
import { rateLimit } from '@/server/http/rate-limit';
import type { LatLng } from '@/lib/geo/place';
import type { RouteSource } from '@/lib/geo/route';

export const dynamic = 'force-dynamic';

const COOK_MIN = 25; // when the kitchen has no prediction for the order
const CACHE_MS = 60_000;
const MIN = 60_000;
const COOKING = ['RECEIVED', 'ACCEPTED', 'PREPARING'];
const TERMINAL_STATUSES = new Set([
  'DELIVERED',
  'CANCELLED',
  'CANCELLED_BY_CUSTOMER',
  'CANCELLED_BY_RESTAURANT',
  'CANCELLED_BY_ADMIN',
  'REFUNDED',
  'DELIVERY_FAILED'
]);

const loadOrder = (id: string) =>
  prisma.order.findUnique({ where: { id }, include: { assignment: { include: { rider: true } }, address: true, branch: true } });
type LiveOrder = NonNullable<Awaited<ReturnType<typeof loadOrder>>>;

const point = (p: { latitude: number | null; longitude: number | null } | null): LatLng | null =>
  p?.latitude != null && p.longitude != null ? { lat: p.latitude, lng: p.longitude } : null;

/** `source` says what the time is based on; `routeSource` whether real roads were used. */
interface Eta {
  etaAt: string | null;
  etaMin: number | null;
  remainingKm?: number;
  polyline?: string;
  source: 'RIDER_GPS' | 'KITCHEN_READY' | 'ASSIGNMENT_FALLBACK' | 'PLACED_FALLBACK' | 'UNKNOWN';
  routeSource?: RouteSource;
  updatedAt: string;
}

async function workOut(order: LiveOrder): Promise<Eta> {
  const now = Date.now();
  const updatedAt = new Date(now).toISOString();
  const at = (ms: number) => ({ etaAt: new Date(ms).toISOString(), etaMin: Math.max(1, Math.round((ms - now) / MIN)) });
  const dest = point(order.address);
  const branch = point(order.branch);
  const a = order.assignment;
  const cookingUntil = order.status === 'ACCEPTED' || order.status === 'PREPARING' ? order.estimatedReadyAt?.getTime() ?? null : null;

  if (dest && a && ['PENDING', 'ACCEPTED', 'PICKED_UP'].includes(a.status) && a.rider.currentLat != null && a.rider.currentLng != null) {
    const from = { lat: a.rider.currentLat, lng: a.rider.currentLng };
    const { source: routeSource, stops } = await orderStops(from, await riderJobs(a.riderId, a.id));
    const i = stops.findIndex((s) => s.assignmentId === a.id && s.type === 'drop');
    const drop = stops[i];
    if (drop) {
      const pickup = stops.find((s) => s.assignmentId === a.id && s.type === 'pickup');
      let wait = 0;
      if (pickup && COOKING.includes(order.status)) {
        const plan = cookingUntil ? null : await prisma.orderDispatchPlan.findUnique({ where: { orderId: order.id }, select: { acceptedAt: true, predictedPrepMin: true } });
        const readyAt = cookingUntil ?? (plan ? plan.acceptedAt.getTime() + plan.predictedPrepMin * MIN : order.placedAt.getTime() + COOK_MIN * MIN);
        wait = Math.max(0, (readyAt - now) / MIN - pickup.etaMin);
      }
      // Before pickup the rider's place is not the customer's business, so the line starts at the restaurant.
      // With another door first there is no line at all: it would show where somebody else lives.
      const start = pickup ? branch : i === 0 ? from : null;
      const polyline = routeSource === 'road' && start ? await roadLine([start, dest]) : undefined;
      return {
        ...at(now + (drop.etaMin + wait + HANDOVER_MIN) * MIN),
        remainingKm: drop.km,
        ...(polyline ? { polyline } : {}),
        source: 'RIDER_GPS',
        routeSource,
        updatedAt
      };
    }
  }

  const since = a?.assignedAt ?? order.placedAt;
  if (!since) return { etaAt: null, etaMin: null, source: 'UNKNOWN', updatedAt };
  const ride = branch && dest ? await planRoute([branch, dest]) : null;
  const best = ride?.routes[0];
  const rideMin = best?.durationMin ?? 0;
  return {
    ...at(cookingUntil ? Math.max(cookingUntil, now) + (rideMin + HANDOVER_MIN) * MIN : since.getTime() + (COOK_MIN + rideMin) * MIN),
    ...(best?.polyline ? { polyline: best.polyline } : {}),
    source: cookingUntil ? 'KITCHEN_READY' : a?.assignedAt ? 'ASSIGNMENT_FALLBACK' : 'PLACED_FALLBACK',
    ...(ride ? { routeSource: ride.source } : {}),
    updatedAt
  };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;

  // H3: require a session. Previously a null session skipped the CUSTOMER
  // ownership check, so an unauthenticated caller holding an order id (resolvable
  // from the public order code) got the live rider GPS-derived ETA.
  const session = await auth();
  if (!session?.user) return new Response('Unauthorized', { status: 401 });
  const uid = session.user.id;
  const limited = await rateLimit(req, { name: 'delivery-eta', key: uid, ignoreIp: true, limit: 120, windowMs: 60_000 });
  if (!limited.ok) return limited.response;

  const order = await loadOrder(orderId);
  if (!order) return new Response('Not found', { status: 404 });
  const allowed =
    order.customerId === uid ||
    session.user.role === 'SUPER_ADMIN' ||
    (session.user.role === 'RIDER' && order.assignment?.rider?.userId === uid) ||
    ((session.user.role === 'ADMIN' || session.user.role === 'KITCHEN') &&
      (await userCanAccessRestaurant(uid, order.branch.restaurantId, order.branchId)));
  if (!allowed) return new Response('Forbidden', { status: 403 });

  const head = { orderId: order.id, status: order.status };
  const headers = { 'Cache-Control': 'private, no-store' };
  if (TERMINAL_STATUSES.has(order.status)) {
    return Response.json({ ...head, etaAt: order.deliveredAt ?? null, etaMin: null, source: 'TERMINAL' }, { headers });
  }
  const a = order.assignment;
  // A new ready time from the kitchen shows at once, not a minute later.
  const state = [order.status, a?.riderId, a?.status, order.estimatedReadyAt?.getTime()].join('-');
  const eta = await wrap(keys.deliveryEta(order.id, state), { ttlMs: CACHE_MS, label: 'delivery-eta' }, () => workOut(order));
  return Response.json({ ...head, ...eta }, { headers });
}
