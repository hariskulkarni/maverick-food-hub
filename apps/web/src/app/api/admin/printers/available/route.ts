import { listPrinters } from '@/server/printers';
import { accessibleOrderScope } from '@/server/tenancy';

export const dynamic = 'force-dynamic';

/** GET /api/admin/printers/available : the printers of every branch whose orders this person sees. Kitchen staff too. */
export async function GET() {
  const scope = await accessibleOrderScope();
  if (!scope) return Response.json({ error: 'Your account has no restaurant.', reason: 'role' }, { status: 403 });
  return Response.json({ printers: await listPrinters({ branchId: { in: scope.branchIds } }) }, { headers: { 'Cache-Control': 'no-store' } });
}
