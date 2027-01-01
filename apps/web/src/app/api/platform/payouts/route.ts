import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { getEffectivePayoutRule } from '@/server/payouts';
import { auth } from '@/server/auth';
import { parseOrJsonError } from '@/server/zod-helpers';
import { clientIp } from '@/server/http/client-ip';
import { jsonError } from '@/server/http/validate';

const Body = z.object({
  name: z.string().min(2),
  notes: z.string().optional().or(z.literal('').transform(() => undefined)),

  // base & distance
  baseAmount:              z.number().min(0).max(10_000),
  perKmAmount:             z.number().min(0).max(10_000),
  firstKmIncluded:         z.number().min(0).max(1000).default(1),
  longDistanceThresholdKm: z.number().min(0).max(1000).default(5),
  longDistanceBonusPerKm:  z.number().min(0).max(10_000).default(0),

  // time-based
  perMinuteAmount:    z.number().min(0).max(10_000).default(0),
  lunchPeakStartMin:  z.number().int().min(0).max(1440).default(720),
  lunchPeakEndMin:    z.number().int().min(0).max(1440).default(870),
  lunchPeakBonus:     z.number().min(0).max(10_000).default(10),
  dinnerPeakStartMin: z.number().int().min(0).max(1440).default(1140),
  dinnerPeakEndMin:   z.number().int().min(0).max(1440).default(1380),
  dinnerPeakBonus:    z.number().min(0).max(10_000).default(10),
  lateNightStartMin:  z.number().int().min(0).max(1440).default(1320),
  lateNightBonus:     z.number().min(0).max(10_000).default(0),
  weekendBonus:       z.number().min(0).max(10_000).default(0),

  // conditions
  rainBonus:          z.number().min(0).max(10_000).default(15),
  codHandlingFee:     z.number().min(0).max(10_000).default(0),
  orderValueSharePct: z.number().min(0).max(100).default(0),

  // performance
  dailyTripBonusThreshold:  z.number().int().min(0).max(10_000).default(0),
  dailyTripBonusAmount:     z.number().min(0).max(10_000).default(0),
  weeklyTripBonusThreshold: z.number().int().min(0).max(10_000).default(0),
  weeklyTripBonusAmount:    z.number().min(0).max(10_000).default(0),
  ratingBonusThreshold:     z.number().min(0).max(5).default(0),
  ratingBonusAmount:        z.number().min(0).max(10_000).default(0),

  // wait time & cancellation
  waitTimeStartMin:   z.number().int().min(0).max(10_000).default(10),
  waitTimePerMin:     z.number().min(0).max(10_000).default(1),
  cancellationPayPct: z.number().int().min(0).max(100).default(50),

  // caps
  minimumPerDelivery: z.number().min(0).max(10_000).default(0),
  maxPerDelivery:     z.number().min(0).max(10_000).default(0),

  // schedule
  effectiveFrom: z.string().datetime().optional(),
  effectiveTo:   z.string().datetime().optional().nullable()
});

export async function POST(req: NextRequest) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const session = await auth();
  const parsed = parseOrJsonError(Body, await req.json().catch(() => null));
  if (parsed instanceof Response) return parsed;
  const data = parsed;

  // A maximum of 0 means "no maximum" (lib/payout-math.ts).
  if (data.maxPerDelivery > 0 && data.minimumPerDelivery > data.maxPerDelivery) return jsonError('The minimum pay cannot be more than the maximum pay.');
  if ((data.lunchPeakBonus > 0 && data.lunchPeakEndMin <= data.lunchPeakStartMin) || (data.dinnerPeakBonus > 0 && data.dinnerPeakEndMin <= data.dinnerPeakStartMin)) {
    return jsonError('A peak period must end after it starts.');
  }

  // A rule starts now unless it is scheduled for later; it never reaches back to trips already taken.
  const now = new Date();
  const start = data.effectiveFrom && new Date(data.effectiveFrom) > now ? new Date(data.effectiveFrom) : now;
  const end = data.effectiveTo ? new Date(data.effectiveTo) : null;
  if (end && end <= start) return Response.json({ error: 'The rule must expire after it starts.' }, { status: 400 });

  // Snapshot the rule being superseded (for the audit trail).
  const { platformRule: prevActive } = await getEffectivePayoutRule(null, start);

  const rule = await prisma.$transaction(async (tx) => {
    // Rules that would start while this one runs are replaced by it.
    await tx.deliveryPayoutRule.updateMany({
      where: { isActive: true, effectiveFrom: { gte: start, ...(end ? { lt: end } : {}) } },
      data: { isActive: false, effectiveTo: now }
    });
    // Without an end date this rule replaces the running one for good; with one, that rule takes over again afterwards.
    if (!end) {
      await tx.deliveryPayoutRule.updateMany({
        where: { isActive: true, effectiveFrom: { lt: start }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: start } }] },
        data: { effectiveTo: start, isActive: start > now }
      });
    }
    return tx.deliveryPayoutRule.create({
    data: {
      ...data,
      // decimals
      baseAmount: data.baseAmount as any,
      perKmAmount: data.perKmAmount as any,
      firstKmIncluded: data.firstKmIncluded as any,
      longDistanceThresholdKm: data.longDistanceThresholdKm as any,
      longDistanceBonusPerKm: data.longDistanceBonusPerKm as any,
      perMinuteAmount: data.perMinuteAmount as any,
      lunchPeakBonus: data.lunchPeakBonus as any,
      dinnerPeakBonus: data.dinnerPeakBonus as any,
      lateNightBonus: data.lateNightBonus as any,
      weekendBonus: data.weekendBonus as any,
      rainBonus: data.rainBonus as any,
      codHandlingFee: data.codHandlingFee as any,
      dailyTripBonusAmount: data.dailyTripBonusAmount as any,
      weeklyTripBonusAmount: data.weeklyTripBonusAmount as any,
      ratingBonusAmount: data.ratingBonusAmount as any,
      waitTimePerMin: data.waitTimePerMin as any,
      minimumPerDelivery: data.minimumPerDelivery as any,
      maxPerDelivery: data.maxPerDelivery as any,
      isActive: true,
      effectiveFrom: start,
      effectiveTo: end
    }
    });
  });

  await audit('payout.rule.publish', {
    actorId: session?.user?.id,
    actorRole: session?.user?.role,
    entityType: 'DeliveryPayoutRule',
    entityId: rule.id,
    before: prevActive ? { id: prevActive.id, name: prevActive.name } : null,
    after: { id: rule.id, name: rule.name, baseAmount: data.baseAmount, perKmAmount: data.perKmAmount, effectiveFrom: start, effectiveTo: end },
    ipAddress: clientIp(req.headers)
  });

  return Response.json(rule);
}
