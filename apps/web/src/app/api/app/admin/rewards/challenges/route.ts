/** GET: every challenge (/platform/challenges) for the staff app. */
import { loadChallenges } from '@/app/admin/challenges/load-challenges';
import { requireSuperAdminApi } from '@/server/api-auth';

export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  return Response.json(await loadChallenges({}), { headers: { 'Cache-Control': 'no-store' } });
}
