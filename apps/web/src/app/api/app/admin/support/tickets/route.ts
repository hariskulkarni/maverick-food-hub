/** GET /api/app/admin/support/tickets: the support page (/platform/support) for the staff app. */
import { requireCapabilityApi } from '@/server/api-auth';
import { loadSupportTickets } from '@/server/support-pages';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireCapabilityApi('ops:read');
  if (gate instanceof Response) return gate;
  return Response.json(await loadSupportTickets(), { headers: { 'Cache-Control': 'no-store' } });
}
