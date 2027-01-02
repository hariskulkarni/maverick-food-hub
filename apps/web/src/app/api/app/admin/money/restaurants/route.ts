/** GET /api/app/admin/money/restaurants: the restaurants and tax rates of /platform/settlements, and whether this is the demo site. */
import { isDemoMode } from '@/lib/demo';
import { requireSuperAdminApi } from '@/server/api-auth';
import { listMoneyRestaurants } from '@/server/platform-money';
import { getSettlementTaxes } from '@/server/platform-settings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const [restaurants, taxes] = await Promise.all([listMoneyRestaurants(), getSettlementTaxes()]);
  return Response.json({ restaurants, taxes, demo: isDemoMode() }, { headers: { 'Cache-Control': 'no-store' } });
}
