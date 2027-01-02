/**
 * GET /api/rider/cod — this rider's cash-on-delivery collections.
 *
 * `cashInHand` is the money the rider still has to hand over, missing amounts
 * included (see codCashOwed). Test orders are left out: their cash is not real.
 *
 * `receipt` says what Flavrly received, when and who took it. The installed app shows `notes`, so the
 * receipt is written there too.
 */
import { auth } from '@/server/rider-auth';
import { prisma } from '@/server/db';
import { codCashOwed } from '@/server/rider-cod';
import { formatIst } from '@/lib/ist';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await auth({ paused: true });
  if (session?.user.role !== 'RIDER') return new Response('Forbidden', { status: 403 });

  const profile = await prisma.riderProfile.findUnique({
    where: { userId: session.user.id },
    select: { id: true },
  });
  if (!profile) return new Response('No rider profile', { status: 404 });

  const collections = await prisma.codCollection.findMany({
    where: { riderId: profile.id, order: { isTest: false } },
    orderBy: { createdAt: 'desc' },
    include: { order: { select: { code: true } } },
  });

  const cashInHand = collections.reduce((s, c) => s + codCashOwed(c), 0);

  // A mismatch is a part payment: who recorded it, and when, is only in the audit log.
  const partial = collections.filter((c) => c.status === 'MISMATCH').map((c) => c.id);
  const logs = partial.length
    ? await prisma.auditLog.findMany({ where: { action: 'cod.reconcile', entityId: { in: partial } }, orderBy: { createdAt: 'asc' }, select: { entityId: true, actorId: true, createdAt: true } })
    : [];
  const logOf = new Map(logs.map((l) => [l.entityId, l])); // the last one wins
  const staffIds = [...collections.map((c) => c.reconciledBy), ...logs.map((l) => l.actorId)].filter((id): id is string => !!id);
  const staff = new Map((await prisma.user.findMany({ where: { id: { in: [...new Set(staffIds)] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const receiptOf = (c: (typeof collections)[number]) => {
    const amount = Number(c.amountCollected ?? 0);
    const log = logOf.get(c.id);
    const at = c.status === 'RECONCILED' ? c.reconciledAt : c.status === 'MISMATCH' ? log?.createdAt : null;
    if (!at || amount <= 0) return null;
    return { amount, at: at.toISOString(), takenBy: staff.get((c.status === 'RECONCILED' ? c.reconciledBy : log?.actorId) ?? '') || 'Flavrly team' };
  };

  return Response.json({
    cashInHand: Math.round(cashInHand * 100) / 100,
    collections: collections.map((c) => {
      const receipt = receiptOf(c);
      return {
        id: c.id,
        orderCode: c.order.code,
        amountToCollect: Number(c.amountToCollect),
        amountCollected: c.amountCollected != null ? Number(c.amountCollected) : null,
        status: c.status,
        collectedAt: c.collectedAt?.toISOString() ?? null,
        reconciledAt: c.reconciledAt?.toISOString() ?? null,
        receipt,
        notes: [receipt && `Received ₹${receipt.amount} on ${formatIst(new Date(receipt.at))} by ${receipt.takenBy}.`, c.notes].filter(Boolean).join(' ') || null,
        createdAt: c.createdAt.toISOString(),
      };
    }),
  });
}
