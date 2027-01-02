/** GET: what /platform/security shows, for the staff app. Never a secret. */
import { requireSuperAdminApi } from '@/server/api-auth';
import { loadPlatformSecurity } from '@/server/platform-security';

export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  return Response.json(await loadPlatformSecurity(), { headers: { 'Cache-Control': 'no-store' } });
}
