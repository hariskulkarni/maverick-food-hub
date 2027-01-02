/** GET /api/app/admin/support/feedback: the feedback page (/platform/feedback) for the staff app. */
import { requireCapabilityApi } from '@/server/api-auth';
import { loadPlatformFeedback } from '@/server/support-pages';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireCapabilityApi('ops:read');
  if (gate instanceof Response) return gate;
  return Response.json(await loadPlatformFeedback(), { headers: { 'Cache-Control': 'no-store' } });
}
