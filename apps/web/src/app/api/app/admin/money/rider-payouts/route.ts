/** GET /api/app/admin/money/rider-payouts: the withdrawals and failed trips of /platform/rider-payouts. */
import { requireCapabilityApi } from '@/server/api-auth';
import { loadRiderPayouts } from '@/server/platform-money';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireCapabilityApi('finance:read');
  if (gate instanceof Response) return gate;
  return Response.json(await loadRiderPayouts(), { headers: { 'Cache-Control': 'no-store' } });
}
