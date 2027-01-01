/**
 * POST /api/customer/delivery-eta
 * Body: { branchId: string, lat: number, lng: number }
 *
 * Returns distance, predicted delivery time, within-radius flag, and a
 * delivery-fee preview: by delivery zone as in checkout, or without zones from
 * the branch's `baseDeliveryFee` + `perKmDeliveryFee`. Public — no auth required (Phase-1 customer flow lets
 * anonymous customers see ETA before signing in to checkout).
 *
 * The delivery-time formula composes three time blocks:
 *   prepTime   — the kitchen's own usual cooking time at this hour (18 min until it has enough orders)
 *   pickupTime — fixed ~3 min for rider handoff at the kitchen
 *   travelTime — haversine(branch→customer) ÷ rider cruise speed (25 km/h)
 *
 * We deliberately use haversine rather than a routing API — the precision
 * delta is < 15% at urban scale and a Mapbox / Google Distance Matrix call
 * would add 300–500ms latency to every restaurant page load + a recurring
 * spend we don't want in Phase 1.
 */
import { hasMapPosition } from '@/lib/geo/place';
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { computeEta, DEFAULT_RIDER_SPEED_KPH } from '@/server/eta';
import { clampTwo } from '@/lib/utils';
import { radiusRefusal } from '@/server/checkout-rules';
import { resolveDeliveryTerms } from '@/server/delivery/placement';
import { routeDistance } from '@/server/geo/routing';
import { choosePrediction, istHour } from '@/server/dispatch/prep';
import { parseOrJsonError } from '@/server/zod-helpers';

const Body = z.object({
  branchId: z.string().min(1),
  lat: z.number().gte(-90).lte(90),
  lng: z.number().gte(-180).lte(180),
});

const PICKUP_BUFFER_MIN = 3;
const DEFAULT_PREP_MIN = 18;

export async function POST(req: NextRequest) {
  const parsed = parseOrJsonError(Body, await req.json().catch(() => null));
  if (parsed instanceof Response) return parsed;
  const data = parsed;

  const branch = await prisma.branch.findUnique({
    where: { id: data.branchId },
    select: {
      id: true,
      restaurantId: true,
      name: true,
      city: true,
      isActive: true,
      latitude: true,
      longitude: true,
      serviceRadiusKm: true,
      baseDeliveryFee: true,
      perKmDeliveryFee: true,
    },
  });
  if (!branch) return Response.json({ error: 'Branch not found' }, { status: 404 });
  if (!hasMapPosition(branch)) {
    return Response.json({
      error: 'branch_no_geo',
      message: 'This branch hasn\'t set its location yet.',
    }, { status: 200 });
  }

  const atCheckout = () => Response.json({ error: 'branch_no_geo', message: 'Checkout shows the delivery time and fee.' }, { status: 200 });
  // A PIN code zone needs the written address, which only checkout has.
  if (await prisma.deliveryZone.count({ where: { branchId: branch.id, isActive: true, type: 'PINCODE' } })) return atCheckout();

  const here = { latitude: data.lat, longitude: data.lng };
  const distanceKm = clampTwo(
    (await routeDistance(
      { lat: branch.latitude, lng: branch.longitude },
      { lat: data.lat, lng: data.lng },
    )).distanceKm,
  );
  // The same terms as checkout: zones decide first, the branch radius and fees only without zones.
  const terms = await resolveDeliveryTerms({ branch, address: here, subtotalPaise: null });
  const legacy = terms.kind === 'legacy';
  const withinRadius = legacy ? !(await radiusRefusal(branch, here)) : terms.kind === 'zone';

  // Travel time (rider speed) + kitchen prep + pickup buffer.
  const travelMin = computeEta(
    { lat: branch.latitude, lng: branch.longitude },
    { lat: data.lat, lng: data.lng },
  ) ?? 0;
  const hour = istHour(new Date());
  const stats = await prisma.restaurantPrepStat.findMany({
    where: { restaurantId: branch.restaurantId, hourBucket: { in: [hour, -1] } },
    select: { hourBucket: true, samples: true, p60Min: true },
  });
  const prepMin = Math.round(choosePrediction(stats, hour, DEFAULT_PREP_MIN).minutes);
  const totalEtaMin = terms.kind === 'zone' ? terms.etaMinutes : Math.max(15, Math.round(travelMin + prepMin + PICKUP_BUFFER_MIN));

  // Without zones: base + per-km. Mirrors the pricing engine's distance billing, first km included in base.
  const billableKm = Math.max(0, distanceKm - 1);
  const deliveryFee = terms.kind === 'zone'
    ? terms.feeRupees
    : clampTwo(Number(branch.baseDeliveryFee) + Number(branch.perKmDeliveryFee) * billableKm);

  return Response.json({
    branchId: branch.id,
    branchName: branch.name,
    branchCity: branch.city,
    distanceKm,
    withinRadius,
    serviceRadiusKm: legacy ? branch.serviceRadiusKm : null,
    etaMin: totalEtaMin,
    etaRange: { min: Math.max(1, totalEtaMin - 5), max: totalEtaMin + 10 },
    deliveryFee,
    riderSpeedKph: DEFAULT_RIDER_SPEED_KPH,
    breakdown: {
      prepMin,
      pickupMin: PICKUP_BUFFER_MIN,
      travelMin: Math.round(travelMin),
    },
  });
}
