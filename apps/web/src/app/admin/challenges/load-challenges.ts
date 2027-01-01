/**
 * Challenges with their lifecycle bucket and counters, for the restaurant page (its own challenges)
 * and the platform page (all of them). Callers check access first.
 */
import { istStartOfDay, istTodayKey } from '@/lib/ist';
import { prisma } from '@/server/db';
import type { Challenge } from './challenges-client';

type Lifecycle = 'active' | 'upcoming' | 'expired';

function lifecycle(c: { validFrom: Date | string; validTo: Date | string | null; isActive: boolean }, now: Date): Lifecycle {
  if (!c.isActive) return 'expired';
  const from = new Date(c.validFrom);
  if (from > now) return 'upcoming';
  if (c.validTo && new Date(c.validTo) < now) return 'expired';
  return 'active';
}

export async function loadChallenges(where: { restaurantId?: string }): Promise<{ challenges: Challenge[]; rewardsThisMonth: number }> {
  const mine = { challenge: where };
  const challenges = await (prisma as any).challenge.findMany({
    where,
    include: { restaurant: { select: { name: true } }, brand: { select: { name: true } } },
    orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }]
  });

  // Counters — group rewards & progress by challengeId in one round-trip each.
  const [issuedGroups, progressGroups] = await Promise.all([
    (prisma as any).challengeReward.groupBy({
      by: ['challengeId'],
      where: mine,
      _count: { _all: true }
    }),
    (prisma as any).challengeProgress.groupBy({
      by: ['challengeId', 'completed'],
      where: mine,
      _count: { _all: true }
    })
  ]);

  const issuedByChallenge = new Map<string, number>(
    (issuedGroups as any[]).map((g) => [g.challengeId, g._count._all])
  );
  const completedByChallenge = new Map<string, number>();
  const totalProgressByChallenge = new Map<string, number>();
  for (const g of progressGroups as any[]) {
    const t = (totalProgressByChallenge.get(g.challengeId) ?? 0) + g._count._all;
    totalProgressByChallenge.set(g.challengeId, t);
    if (g.completed) completedByChallenge.set(g.challengeId, g._count._all);
  }

  // Rewards issued this month (cheap aggregate for one of the KPI tiles).
  const monthStart = istStartOfDay(`${istTodayKey().slice(0, 7)}-01`);
  const rewardsThisMonth = await (prisma as any).challengeReward.count({
    where: { ...mine, issuedAt: { gte: monthStart } }
  });

  const now = new Date();
  const enriched = (challenges as any[]).map((c) => ({
    ...c,
    lifecycle: lifecycle(c, now),
    counters: {
      totalIssued: issuedByChallenge.get(c.id) ?? 0,
      completedCount: completedByChallenge.get(c.id) ?? 0,
      participantCount: totalProgressByChallenge.get(c.id) ?? 0
    }
  }));

  return { challenges: JSON.parse(JSON.stringify(enriched)), rewardsThisMonth };
}

/** Running challenges of the platform or the brand that also count orders of this restaurant, without their totals. */
export async function loadPlatformChallenges(brandId: string | null): Promise<Challenge[]> {
  const now = new Date();
  const rows = await prisma.challenge.findMany({
    where: {
      restaurantId: null,
      OR: [{ brandId: null }, ...(brandId ? [{ brandId }] : [])],
      isActive: true,
      validFrom: { lte: now },
      AND: { OR: [{ validTo: null }, { validTo: { gte: now } }] },
    },
    select: {
      id: true, name: true, description: true, type: true, target: true, window: true, minOrderValue: true, rewardType: true, rewardValue: true,
      rewardMaxDiscount: true, rewardValidityDays: true, validFrom: true, validTo: true, priority: true, isActive: true, brand: { select: { name: true } },
    },
    orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
  });
  return JSON.parse(JSON.stringify(rows.map((c) => ({ ...c, restaurant: null, lifecycle: 'active', counters: null }))));
}
