/**
 * GET /api/app/admin/riders/platform/candidates?orderId=: riders a super admin may move an order to, best first.
 * The restaurant's own list (/api/admin/orders/[id]/suggest-riders) is for that restaurant's admins only.
 */
import { NextRequest } from 'next/server';
import { requireSuperAdminApi } from '@/server/api-auth';
import { prisma } from '@/server/db';
import { eligibleRiders } from '@/server/eligible-riders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const id = req.nextUrl.searchParams.get('orderId') ?? '';
  const order = id && (await prisma.order.findUnique({ where: { id }, select: { id: true } }));
  if (!order) return Response.json({ error: 'Order not found.', reason: 'not_found' }, { status: 404 });
  return Response.json(await eligibleRiders(id), { headers: { 'Cache-Control': 'no-store' } });
}
