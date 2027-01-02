/**
 * Shared helpers for the rider Earnings & Payments feature bundle.
 *
 * Everything money-related that more than one route needs lives here so the
 * payout / incentive / surge / COD handlers stay thin. Prisma `Decimal`s are
 * always normalised to plain `number`s before they leave this module.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from './db';
import { log } from './log';
import { audit } from './audit';
import { codCashInHand } from './rider-cod';
import { istDayKey, istParts, istStartOfDay, istStartOfWeek } from '@/lib/ist';

type BalanceDb = Pick<Prisma.TransactionClient, 'riderProfile' | 'riderPayout' | 'codCollection'>;

/**
 * A rider's withdrawable balance: lifetime earnings minus everything that has
 * already been paid out or is in flight, minus COD cash the rider is still
 * holding (P1-6 — that cash is platform money; it is netted against what we
 * owe the rider until finance reconciles it). FAILED payouts are excluded —
 * that money never left, so it's still available.
 *
 * Pass a transaction client to read inside a locked withdrawal transaction.
 */
export async function computeAvailableBalance(riderProfileId: string, db: BalanceDb = prisma): Promise<number> {
  const profile = await db.riderProfile.findUnique({
    where: { id: riderProfileId },
    select: { totalEarnings: true },
  });
  if (!profile) return 0;

  const drawn = await db.riderPayout.aggregate({
    where: { riderId: riderProfileId, status: { not: 'FAILED' } },
    _sum: { amount: true },
  });
  const cashHeld = await codCashInHand(db, riderProfileId);

  const lifetime = Number(profile.totalEarnings);
  const paidOrPending = Number(drawn._sum.amount ?? 0);
  // Never report a negative balance — clamp at zero.
  return Math.max(0, Math.round((lifetime - paidOrPending - cashHeld) * 100) / 100);
}

/**
 * Credits to a rider's lifetime earnings that belong to no trip: target bonuses, adjustments by Flavrly and
 * referral bonuses. The first two are read from the audit log, which keeps the amount really paid even after
 * the target is edited or deleted.
 */
export async function riderExtraCredits(riderId: string, from: Date, to: Date = new Date()): Promise<{ id: string; at: Date; amount: number; label: string }[]> {
  const createdAt = { gte: from, lte: to };
  const [logs, referrals] = await Promise.all([
    prisma.auditLog.findMany({
      where: {
        createdAt,
        OR: [
          { action: 'rider.incentive.bonus', after: { path: ['riderId'], equals: riderId } },
          { action: 'rider.earnings.adjust', entityId: riderId },
        ],
      },
      select: { id: true, action: true, after: true, createdAt: true },
    }),
    prisma.riderReferral.findMany({
      where: { referrerId: riderId, status: 'REWARDED', rewardedAt: createdAt },
      select: { id: true, bonusAmount: true, rewardedAt: true },
    }),
  ]);
  return [
    ...logs.map((l) => {
      const after = l.after as { bonus?: number; amount?: number };
      const bonus = l.action === 'rider.incentive.bonus';
      return { id: l.id, at: l.createdAt, amount: Number((bonus ? after.bonus : after.amount) ?? 0), label: bonus ? 'Target bonus' : 'Adjustment by Flavrly' };
    }),
    ...referrals.map((r) => ({ id: r.id, at: r.rewardedAt!, amount: Number(r.bonusAmount), label: 'Referral bonus' })),
  ].filter((c) => c.amount !== 0);
}

/** IST calendar-day key, e.g. "2026-05-14" (P1-16: periods are IST, not server-local). */
export function dayKey(d: Date): string {
  return istDayKey(d);
}

/**
 * ISO-8601 week key, e.g. "2026-W20". Week starts Monday; the week-number
 * algorithm is the standard "Thursday of the current week" approach.
 */
export function weekKey(d: Date): string {
  const p = istParts(d);
  const date = new Date(Date.UTC(p.year, p.month - 1, p.day));
  const dayNum = date.getUTCDay() || 7; // Sun → 7
  date.setUTCDate(date.getUTCDate() + 4 - dayNum); // shift to Thursday
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${`${week}`.padStart(2, '0')}`;
}

/** Start of the IST calendar day containing `d`. */
export function startOfDay(d: Date): Date {
  return istStartOfDay(d);
}

/** Start of the IST ISO week (Monday 00:00 IST) containing `d`. */
export function startOfWeek(d: Date): Date {
  return istStartOfWeek(d);
}

/**
 * Count a rider's DELIVERED assignments delivered on/after `since`, test orders left out. Used to
 * compute live incentive progress for the current day / week.
 */
export async function countDeliveriesSince(riderProfileId: string, since: Date): Promise<number> {
  return prisma.riderAssignment.count({
    where: {
      riderId: riderProfileId,
      status: 'DELIVERED',
      deliveredAt: { gte: since },
      order: { isTest: false },
    },
  });
}

export interface IncentiveOutcome {
  incentiveId: string;
  title: string;
  periodKey: string;
  deliveriesDone: number;
  targetDeliveries: number;
  achieved: boolean;
  /** Bonus credited to the rider on THIS call (0 if already paid or not yet achieved). */
  bonusCredited: number;
}

/**
 * Advance a rider's incentive progress after a delivery and pay out any newly
 * achieved slabs.
 *
 * For every currently-active RiderIncentive, we recompute the rider's delivery
 * count for the relevant period (DAILY → today, WEEKLY → this ISO week) from the
 * source of truth (DELIVERED assignments) rather than blindly incrementing, so
 * the progress is self-correcting and safe to call more than once. When the
 * count reaches the target and the slab hasn't been paid yet, we mark it
 * achieved and credit the flat bonus to the rider's lifetime earnings — guarded
 * by `bonusPaid` inside a transaction so a bonus can never be paid twice even
 * under concurrent deliveries.
 *
 * Best-effort: never throws into the delivery path. Returns what happened for
 * logging / UI.
 */
export async function applyIncentivesForDelivery(riderProfileId: string, now = new Date()): Promise<IncentiveOutcome[]> {
  try {
    const active = await prisma.riderIncentive.findMany({
      where: {
        isActive: true,
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gt: now } }],
      },
    });
    if (active.length === 0) return [];

    const outcomes: IncentiveOutcome[] = [];

    for (const inc of active) {
      const periodStart = inc.period === 'WEEKLY' ? startOfWeek(now) : startOfDay(now);
      const periodKey = inc.period === 'WEEKLY' ? weekKey(now) : dayKey(now);
      const deliveriesDone = await countDeliveriesSince(riderProfileId, periodStart);
      const target = inc.targetDeliveries;
      const nowAchieved = deliveriesDone >= target;
      const bonus = Number(inc.bonusAmount);

      // Upsert progress with the recomputed count. Mark achieved if the bar is
      // cleared (achievedAt only stamped on the first transition).
      const progress = await prisma.riderIncentiveProgress.upsert({
        where: { incentiveId_riderId_periodKey: { incentiveId: inc.id, riderId: riderProfileId, periodKey } },
        create: {
          incentiveId: inc.id,
          riderId: riderProfileId,
          periodKey,
          deliveriesDone,
          achieved: nowAchieved,
          achievedAt: nowAchieved ? now : null,
        },
        update: {
          deliveriesDone,
          achieved: nowAchieved ? true : undefined,
        },
      });
      // P2-23: stamp achievedAt only on the first transition to achieved —
      // later deliveries in the same period must not move it forward.
      if (nowAchieved && !progress.achievedAt) {
        await prisma.riderIncentiveProgress.updateMany({
          where: { id: progress.id, achievedAt: null },
          data: { achievedAt: now },
        });
      }

      let bonusCredited = 0;
      if (nowAchieved && !progress.bonusPaid && bonus > 0) {
        // Atomically claim the payout: only the writer that flips bonusPaid
        // false→true (count === 1) credits the rider. Concurrent calls see 0.
        const claimed = await prisma.$transaction(async (tx) => {
          const res = await tx.riderIncentiveProgress.updateMany({
            where: { id: progress.id, bonusPaid: false },
            data: { bonusPaid: true },
          });
          if (res.count !== 1) return false;
          await tx.riderProfile.update({
            where: { id: riderProfileId },
            data: { totalEarnings: { increment: bonus as any } },
          });
          return true;
        });
        if (claimed) {
          bonusCredited = bonus;
          await audit('rider.incentive.bonus', {
            actorRole: 'SYSTEM',
            entityType: 'RiderIncentiveProgress',
            entityId: progress.id,
            after: { riderId: riderProfileId, incentiveId: inc.id, periodKey, bonus, deliveriesDone, target },
          });
        }
      }

      outcomes.push({
        incentiveId: inc.id,
        title: inc.title,
        periodKey,
        deliveriesDone,
        targetDeliveries: target,
        achieved: nowAchieved,
        bonusCredited,
      });
    }

    return outcomes;
  } catch (e) {
    // Incentives must never break delivery confirmation.
    log.error({ riderProfileId, err: (e as Error).message }, 'rider incentives not applied after a delivery');
    return [];
  }
}
