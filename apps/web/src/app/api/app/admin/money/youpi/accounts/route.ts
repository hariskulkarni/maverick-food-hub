/** GET /api/app/admin/money/youpi/accounts: /platform/youpi/accounts, and who asks: nobody verifies an account they registered. */
import { requireCapabilityApi } from '@/server/api-auth';
import { loadYoupiAccounts } from '@/server/platform-money';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireCapabilityApi('platform:admin');
  if (gate instanceof Response) return gate;
  return Response.json({ currentUserId: gate.user.id, ...(await loadYoupiAccounts()) }, { headers: { 'Cache-Control': 'no-store' } });
}
