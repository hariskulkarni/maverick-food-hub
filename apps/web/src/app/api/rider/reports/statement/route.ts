import { RESTAURANT_HAS_CASH } from '@/lib/checkout-helpers';
import { NextRequest } from 'next/server';
import { auth } from '@/server/rider-auth';
import { prisma } from '@/server/db';
import { parseRange, deliverReport, reportRoute } from '@/server/reports/range';
import { riderExtraCredits } from '@/server/rider-payments';
import { tripLabel } from '@/server/rider-trip-pay';

export const GET = reportRoute(async (req: NextRequest) => {
  const session = await auth({ paused: true });
  if (!session?.user) return new Response('Unauthorized', { status: 401 });
  const profile = await prisma.riderProfile.findUnique({ where: { userId: session.user.id } });
  if (!profile) return new Response('No rider profile', { status: 404 });

  const { from, to, format } = parseRange(new URL(req.url));

  const assignments = await prisma.riderAssignment.findMany({
    where: {
      riderId: profile.id,
      order: { isTest: false },
      // Trips cancelled after pickup are paid too.
      OR: [{ status: 'DELIVERED', deliveredAt: { gte: from, lte: to } }, { cancelPaidAt: { gte: from, lte: to } }]
    },
    orderBy: { assignedAt: 'desc' },
    select: {
      deliveredAt: true,
      cancelPaidAt: true,
      failedTripPay: true,
      baseEarningsAmt: true,
      bonusAmt: true,
      tipAmt: true,
      earningsAmt: true,
      order: {
        select: {
          code: true,
          codCollection: { select: { amountCollected: true, amountToCollect: true, status: true, notes: true } }
        }
      }
    }
  });

  const rows = assignments.map((a) => {
    const cod = a.order.codCollection;
    const codCollected = cod && (cod.status === 'COLLECTED' || cod.status === 'RECONCILED' || cod.status === 'PARTIAL_COLLECTED' || cod.notes?.includes(RESTAURANT_HAS_CASH))
      ? Number(cod.amountCollected ?? cod.amountToCollect)
      : 0;
    return [
      tripLabel(a),
      (a.deliveredAt ?? a.cancelPaidAt)?.toISOString() ?? '',
      Number(a.baseEarningsAmt).toFixed(2),
      Number(a.bonusAmt).toFixed(2),
      (Number(a.earningsAmt) - Number(a.tipAmt)).toFixed(2), // old tips were never charged to anyone
      codCollected.toFixed(2)
    ];
  });

  const extras = (await riderExtraCredits(profile.id, from, to)).map((x) => [x.label, x.at.toISOString(), '0.00', x.amount.toFixed(2), x.amount.toFixed(2), '0.00']);

  return deliverReport({
    format,
    from,
    to,
    owner: session.user.name ?? 'Rider',
    headers: ['orderCode', 'deliveredAt', 'base', 'bonus', 'total', 'codCollected'],
    rows: [...rows, ...extras].sort((a, b) => b[1].localeCompare(a[1])),
    basename: 'rider-statement'
  });
});
