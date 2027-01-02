/** The people of /platform/users, for the page and the staff app. */
import { prisma } from '@/server/db';
import { EXISTING_ACCOUNT } from '@/server/erase-customer';
import { REVENUE_ORDER } from '@/server/reports/revenue';

const ROLES = ['CUSTOMER', 'ADMIN', 'KITCHEN', 'RIDER', 'SUPER_ADMIN', 'ADMIN_ASSIST', 'DEVELOPER', 'QA', 'GUEST'];

export async function loadPlatformUsers({ role, q, period, state, take }: { role: string; q: string; period: string; state: string; take: number }) {
  const since =
    period === '7d' ? new Date(Date.now() - 7 * 86_400_000)
    : period === '30d' ? new Date(Date.now() - 30 * 86_400_000)
    : period === '90d' ? new Date(Date.now() - 90 * 86_400_000)
    : null;

  const where: any = {};
  if (role && ROLES.includes(role)) where.role = role;
  if (state === 'suspended') Object.assign(where, { suspendedAt: { not: null }, deletedAt: null });
  if (state === 'deleted') where.deletedAt = { not: null };
  if (since) where.createdAt = { gte: since };
  if (q) {
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { email: { contains: q, mode: 'insensitive' } },
      { phone: { contains: q } }
    ];
  }

  const [users, counts, matching] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take,
      // Only what the table shows — never serialize password hashes / TOTP secrets to the client.
      select: { id: true, name: true, email: true, phone: true, role: true, createdAt: true, suspendedAt: true, deletedAt: true, _count: { select: { orders: { where: REVENUE_ORDER } } } }
    }),
    prisma.user.groupBy({ by: ['role'], where: EXISTING_ACCOUNT, _count: true }),
    prisma.user.count({ where })
  ]);

  const total = counts.reduce((s, c) => s + c._count, 0);
  const byRole: Record<string, number> = {};
  for (const c of counts) byRole[c.role] = c._count;
  return { users, matching, total, byRole };
}
