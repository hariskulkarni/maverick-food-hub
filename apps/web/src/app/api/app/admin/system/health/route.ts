/** GET: the snapshot of /platform/system-health for the staff app. */
import { requireSuperAdminApi } from '@/server/api-auth';
import { loadSystemHealth } from '@/server/platform-health';

export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  return Response.json(await loadSystemHealth(), { headers: { 'Cache-Control': 'no-store' } });
}
