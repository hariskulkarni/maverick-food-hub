/** GET /api/app/admin/money/rules: the rider pay rules of /platform/payouts. */
import { requireCapabilityApi } from '@/server/api-auth';
import { loadPayoutRules } from '@/server/platform-money';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireCapabilityApi('finance:read');
  if (gate instanceof Response) return gate;
  return Response.json(await loadPayoutRules(), { headers: { 'Cache-Control': 'no-store' } });
}
