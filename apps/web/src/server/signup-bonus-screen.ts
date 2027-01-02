/** The signup bonus screen: the settings, the last 30 days and the newest 20 bonuses. For the platform page and the staff app; callers check access first. */
import { prisma } from '@/server/db';
import { SIGNUP_BONUS_CONFIG_FIELDS, SIGNUP_BONUS_GRANT_FIELDS } from '@/server/platform-rows';

const DEFAULTS = {
  id: 'singleton',
  isActive: false,
  totalAmount: 100 as any,
  splitCount: 5,
  perOrderCap: null as any,
  minOrderValue: null as any,
  phoneCheckEnabled: true,
  ipCheckEnabled: true,
  deviceCheckEnabled: false,
  validityDays: 90
};

export async function loadSignupBonusScreen() {
  // Singleton — create on first read so the editor never starts blank.
  let cfg = await (prisma as any).signupBonusConfig.findUnique({ where: { id: 'singleton' }, select: SIGNUP_BONUS_CONFIG_FIELDS });
  if (!cfg) cfg = await (prisma as any).signupBonusConfig.create({ data: DEFAULTS, select: SIGNUP_BONUS_CONFIG_FIELDS });

  const sinceDate = new Date(Date.now() - 30 * 86_400_000);

  const [grantsIssued, totalsAgg, revokedCount, refusedCount, recentGrants] = await Promise.all([
    (prisma as any).signupBonusGrant.count({ where: { createdAt: { gte: sinceDate } } }),
    (prisma as any).signupBonusGrant.aggregate({
      _sum: { totalAmount: true, usedAmount: true },
      where: { createdAt: { gte: sinceDate } }
    }),
    (prisma as any).signupBonusGrant.count({ where: { revokedAt: { gte: sinceDate } } }),
    prisma.auditLog.count({
      where: { action: 'signup_bonus.refused', createdAt: { gte: sinceDate } }
    }),
    (prisma as any).signupBonusGrant.findMany({
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: SIGNUP_BONUS_GRANT_FIELDS
    })
  ]);

  const stats = {
    grantsIssued,
    totalCredited: Number(totalsAgg._sum?.totalAmount ?? 0),
    totalUsed:     Number(totalsAgg._sum?.usedAmount ?? 0),
    revokedCount,
    refusedCount
  };

  return { config: JSON.parse(JSON.stringify(cfg)), stats, recentGrants: JSON.parse(JSON.stringify(recentGrants)) };
}
