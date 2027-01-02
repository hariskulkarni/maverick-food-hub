/** GET: the audit log of /platform/audit-log for the staff app. */
import { NextRequest } from 'next/server';
import { takeParam } from '@/lib/load-older';
import { requireSuperAdminApi } from '@/server/api-auth';
import { loadAuditLog } from '@/server/platform-audit-log';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { take, ...filters } = Object.fromEntries(req.nextUrl.searchParams) as Record<string, string | undefined>;
  return Response.json(await loadAuditLog(filters, takeParam(take, 50)), { headers: { 'Cache-Control': 'no-store' } });
}
