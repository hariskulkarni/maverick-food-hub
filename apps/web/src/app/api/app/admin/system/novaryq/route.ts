/** GET: the restaurants and failed syncs of /platform/novaryq for the staff app. Shows the switch, never changes it. */
import { NextRequest } from 'next/server';
import { requireSuperAdminApi } from '@/server/api-auth';
import { novaryqProblems, platformNovaryqConsole, type ConsoleView } from '@/server/novaryq/platform';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const sp = req.nextUrl.searchParams;
  const view = (['on', 'attention', 'not_set_up'] as ConsoleView[]).find((v) => v === sp.get('view')) ?? 'all';
  const [restaurants, problems] = await Promise.all([
    platformNovaryqConsole({ q: (sp.get('q') ?? '').slice(0, 80), view }),
    novaryqProblems(),
  ]);
  return Response.json({ ...restaurants, problems }, { headers: { 'Cache-Control': 'no-store' } });
}
