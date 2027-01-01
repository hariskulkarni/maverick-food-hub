import { requireCapabilityApi } from '@/server/api-auth';
import { loadLastKnown } from '@/server/live-fleet';

/** GET /api/platform/riders/last-known: where off-duty riders were when they last worked. Platform staff (ops:read) only. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireCapabilityApi('ops:read');
  if (gate instanceof Response) return gate;
  return Response.json({ riders: await loadLastKnown() }, { headers: { 'Cache-Control': 'no-store' } });
}
