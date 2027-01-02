/** GET: what /platform/rider-incidents loads, for the staff app. */
import { requireCapabilityApi } from '@/server/api-auth';
import { loadIncidentsPage } from '@/server/fleet-pages';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireCapabilityApi('riders:read');
  if (gate instanceof Response) return gate;
  return Response.json(await loadIncidentsPage(), { headers: { 'Cache-Control': 'no-store' } });
}
