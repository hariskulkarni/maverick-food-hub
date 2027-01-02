/** GET /api/app/admin/money/cod: the cash records of /platform/cod, with the fields its list and its panel show. */
import { requireCapabilityApi } from '@/server/api-auth';
import { loadCodCollections } from '@/server/platform-money';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireCapabilityApi('finance:read');
  if (gate instanceof Response) return gate;
  const { collections, riders, kpi } = await loadCodCollections();
  return Response.json({
    kpi,
    riders,
    rows: collections.map((c) => ({
      id: c.id, orderId: c.orderId, riderId: c.riderId, code: c.order.code, total: Number(c.order.total),
      due: Number(c.amountToCollect), collected: c.amountCollected === null ? null : Number(c.amountCollected),
      status: c.status, notes: c.notes, createdAt: c.createdAt, collectedAt: c.collectedAt, reconciledAt: c.reconciledAt,
      rider: c.rider.user.name, phone: c.rider.user.phone,
    })),
  }, { headers: { 'Cache-Control': 'no-store' } });
}
