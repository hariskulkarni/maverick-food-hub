/** GET /api/app/admin/money: what waits for a decision about money, for the first money screen of the staff app. */
import { requireCapabilityApi } from '@/server/api-auth';
import { prisma } from '@/server/db';
import { paymentMode } from '@/server/payments/mode';
import { can } from '@/server/permissions';
import { loadCodTotals, loadRiderPayouts } from '@/server/platform-money';
import { razorpayAttention } from '@/server/razorpay/read';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireCapabilityApi('finance:read');
  if (gate instanceof Response) return gate;
  const [payouts, cod, mode, admin] = await Promise.all([
    loadRiderPayouts(),
    loadCodTotals(),
    paymentMode(),
    // These have pages that need more than finance:read.
    can(gate.user.role, 'platform:admin')
      ? Promise.all([razorpayAttention(null), prisma.youpiFeatureRequest.count({ where: { status: 'REQUESTED' } }), prisma.pgReconException.count({ where: { status: { not: 'RESOLVED' } } })])
      : null,
  ]);
  return Response.json({
    payouts: { ...payouts.kpi, late: payouts.rows.filter((r) => r.late).length, trips: payouts.trips.length },
    cod,
    mode,
    razorpay: admin?.[0] ?? null,
    youpi: admin && { requests: admin[1], exceptions: admin[2] },
  }, { headers: { 'Cache-Control': 'no-store' } });
}
