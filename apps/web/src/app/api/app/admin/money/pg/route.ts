/** GET /api/app/admin/money/pg?q=&bucket= : /admin/flavrly-pg for the staff app. */
import type { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { requirePgRestaurantAdmin } from '@/server/pg/admin-access';
import { ATTEMPT_BUCKETS, loadMerchantPgDashboard, type AttemptBucket } from '@/server/pg/dashboards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gate = await requirePgRestaurantAdmin();
  if (gate instanceof Response) return gate;
  const asked = req.nextUrl.searchParams.get('bucket') ?? '';
  const bucket = Object.hasOwn(ATTEMPT_BUCKETS, asked) ? (asked as AttemptBucket) : undefined;
  const [feature, d] = await Promise.all([
    prisma.youpiFeatureRequest.findUnique({ where: { restaurantId: gate.restaurant.id }, select: { status: true } }),
    loadMerchantPgDashboard(gate.restaurant.id, { q: req.nextUrl.searchParams.get('q') ?? '', bucket }),
  ]);
  return Response.json({
    feature: feature?.status ?? null,
    accounts: d.accounts.map((a) => ({ id: a.id, vpa: a.vpa, status: a.status, legalEntityName: a.legalEntityName, ifsc: a.ifsc, accountLast4: a.accountLast4, paused: !!a.disabledForNewAt })),
    counts: d.counts,
    attempts: d.attempts.map((a) => ({ id: a.id, orderId: a.orderId, orderCode: a.orderCode, state: a.state, amountPaise: a.expectedAmountPaise, utr: a.observedUtr, reviewReason: a.reviewReason, createdAt: a.createdAt })),
    unmatchedCredits: d.unmatchedCredits,
    exceptions: d.exceptions.map((e) => ({ id: e.id, kind: e.kind, status: e.status, amountPaise: e.amountPaise, orderCode: e.orderCode, createdAt: e.createdAt })),
    imports: d.imports,
    // Who asked for a refund may not approve it; the app needs only to know whether that is you.
    refunds: d.refunds.map(({ requestedById, approvedById, ...r }) => ({ ...r, mine: requestedById === gate.session.user.id, approved: !!approvedById })),
    heldOrders: d.heldOrders,
    health: d.health,
  }, { headers: { 'Cache-Control': 'no-store' } });
}
