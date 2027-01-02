/** GET: the details panel of /platform/restaurants for the staff app, with today's orders and why a branch is closed. */
import { NextRequest } from 'next/server';
import { istStartOfDay } from '@/lib/ist';
import { requireCapabilityApi } from '@/server/api-auth';
import { isPaused } from '@/server/branch-pause';
import { prisma } from '@/server/db';
import { fssaiBlocker } from '@/server/food-license';
import { loadRestaurantDetail } from '@/server/platform-restaurants';
import { REVENUE_ORDER } from '@/server/reports/revenue';

export const dynamic = 'force-dynamic';

export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireCapabilityApi('ops:read');
  if (gate instanceof Response) return gate;
  const { id } = await params;
  const detail = await loadRestaurantDetail(id);
  if (!detail) return Response.json({ error: 'Restaurant not found.' }, { status: 404 });

  const branches = await Promise.all(detail.restaurant.branches.map(async (b) => {
    const pause = b.isActive ? null : await isPaused(b.id);
    // Reading a pause that has just ended reopens the branch.
    const isActive = b.isActive || (await prisma.branch.findUnique({ where: { id: b.id }, select: { isActive: true } }))?.isActive === true;
    return { ...b, isActive, pause: pause?.paused ? { until: pause.until ?? null, reason: pause.reason ?? null } : null, fssaiIssue: fssaiBlocker(b.fssaiLicenseNumber, b.fssaiExpiresOn, b.fssaiCheckedOn) };
  }));
  const [today, signup] = await Promise.all([
    prisma.order.aggregate({
      where: { ...REVENUE_ORDER, branch: { restaurantId: id }, placedAt: { gte: istStartOfDay() } },
      _sum: { total: true },
      _count: true
    }),
    prisma.restaurant.findUnique({ where: { id }, select: { owner: { select: { emailConfirmation: { select: { confirmedAt: true } } } } } })
  ]);
  return Response.json({
    ...detail,
    restaurant: { ...detail.restaurant, branches },
    // Only signups have a confirmation row; every other account counts as fine.
    ownerEmailUnconfirmed: !!detail.restaurant.owner.email && !!signup?.owner.emailConfirmation && !signup.owner.emailConfirmation.confirmedAt,
    today: { orders: today._count, sales: Number(today._sum.total ?? 0) }
  }, { headers: { 'Cache-Control': 'no-store' } });
}
