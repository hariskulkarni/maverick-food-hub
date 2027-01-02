/** GET: what /platform/riders/devices loads, for the staff app. */
import { requireCapabilityApi } from '@/server/api-auth';
import { loadDeviceRows } from '@/server/rider-insights/devices';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireCapabilityApi('riders:read');
  if (gate instanceof Response) return gate;
  return Response.json({ now: Date.now(), rows: await loadDeviceRows() }, { headers: { 'Cache-Control': 'no-store' } });
}
