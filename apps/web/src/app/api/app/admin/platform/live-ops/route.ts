/** GET: what /platform/live-ops shows, for the staff app, and today's failed payments. */
import { istStartOfDay } from '@/lib/ist';
import { requireCapabilityApi } from '@/server/api-auth';
import { prisma } from '@/server/db';
import { loadLiveOps } from '@/server/platform-live-ops';

export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireCapabilityApi('ops:read');
  if (gate instanceof Response) return gate;
  const [{ escalations, counts, activeSos }, paymentFailedToday] = await Promise.all([
    loadLiveOps(),
    prisma.order.count({ where: { isTest: false, status: 'PAYMENT_FAILED', placedAt: { gte: istStartOfDay() } } })
  ]);
  return Response.json({
    counts: { ...counts, paymentFailedToday },
    alerts: escalations,
    sos: activeSos.map((s) => ({ id: s.id, riderId: s.riderId, name: s.rider.user?.name ?? null, phone: s.rider.user?.phone ?? null, note: s.note, triggeredAt: s.triggeredAt }))
  }, { headers: { 'Cache-Control': 'no-store' } });
}
