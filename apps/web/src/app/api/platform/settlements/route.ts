/**
 * GET /api/platform/settlements?restaurantId=&from=&to=
 * Returns the full computed settlement report (summary, payout breakup, order
 * lines, discounts summary, tax) for a restaurant + date window. Super-admin.
 */
import { NextRequest } from 'next/server';
import { requireSuperAdminApi } from '@/server/api-auth';
import { buildSettlementReport, SETTLEMENT_DAYS } from '@/server/settlement';
import { log } from '@/server/log';
import { prisma } from '@/server/db';
import { parseRange } from '@/server/reports/range';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const url = new URL(req.url);
  const restaurantId = url.searchParams.get('restaurantId') ?? '';
  if (!restaurantId) return Response.json({ ok: false, message: 'restaurantId required' }, { status: 400 });
  if (!(await prisma.restaurant.count({ where: { id: restaurantId } }))) return Response.json({ ok: false, message: 'Restaurant not found' }, { status: 404 });
  try {
    const { from, to } = parseRange(url, SETTLEMENT_DAYS);
    const report = await buildSettlementReport(restaurantId, from, to);
    return Response.json({ ok: true, report });
  } catch (e) {
    if (e instanceof Response) return e;
    log.error({ err: e, restaurantId }, 'settlement report failed');
    return Response.json({ ok: false, message: 'Could not build the settlement report.' }, { status: 500 });
  }
}
