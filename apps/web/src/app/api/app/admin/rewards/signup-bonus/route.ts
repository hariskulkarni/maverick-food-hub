/** GET: the signup bonus screen (/platform/signup-bonus) for the staff app. */
import { requireSuperAdminApi } from '@/server/api-auth';
import { loadSignupBonusScreen } from '@/server/signup-bonus-screen';

export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  return Response.json(await loadSignupBonusScreen(), { headers: { 'Cache-Control': 'no-store' } });
}
