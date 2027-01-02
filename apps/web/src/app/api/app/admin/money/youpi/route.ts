/** GET /api/app/admin/money/youpi: /platform/youpi. The summary is masked when it is saved. */
import { requireCapabilityApi } from '@/server/api-auth';
import { loadYoupi } from '@/server/platform-money';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireCapabilityApi('platform:admin');
  if (gate instanceof Response) return gate;
  return Response.json(await loadYoupi(), { headers: { 'Cache-Control': 'no-store' } });
}
