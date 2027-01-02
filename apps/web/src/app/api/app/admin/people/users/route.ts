/** GET: the people of /platform/users for the staff app. */
import { NextRequest } from 'next/server';
import { takeParam } from '@/lib/load-older';
import { requireSuperAdminApi } from '@/server/api-auth';
import { loadPlatformUsers } from '@/server/platform-users';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const sp = req.nextUrl.searchParams;
  const get = (key: string) => sp.get(key) ?? '';
  const data = await loadPlatformUsers({ role: get('role').toUpperCase(), q: get('q').trim(), period: get('period'), state: get('state'), take: takeParam(get('take'), 50) });
  return Response.json(data, { headers: { 'Cache-Control': 'no-store' } });
}
