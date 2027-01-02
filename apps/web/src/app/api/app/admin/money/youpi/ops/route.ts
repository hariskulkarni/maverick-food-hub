/** GET /api/app/admin/money/youpi/ops: /platform/youpi/ops, and who asks: every step needs a second person. */
import { requireCapabilityApi } from '@/server/api-auth';
import { loadPlatformPgOps } from '@/server/pg/dashboards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireCapabilityApi('platform:admin');
  if (gate instanceof Response) return gate;
  return Response.json({ currentUserId: gate.user.id, ops: await loadPlatformPgOps() }, { headers: { 'Cache-Control': 'no-store' } });
}
