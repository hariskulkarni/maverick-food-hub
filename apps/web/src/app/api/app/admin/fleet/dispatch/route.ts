/** GET: the first range and the filter choices of /platform/dispatch-insights, for the staff app. */
import { requireSuperAdminApi } from '@/server/api-auth';
import { defaultRange } from '@/server/dispatch/insights';
import { loadDispatchChoices } from '@/server/fleet-pages';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  return Response.json({ range: defaultRange(), ...(await loadDispatchChoices()) }, { headers: { 'Cache-Control': 'no-store' } });
}
