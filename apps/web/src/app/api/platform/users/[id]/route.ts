import { NextRequest } from 'next/server';
import { z } from 'zod';
import { RATING_COUNT, earnedRating } from '@/server/active-rider';
import { prisma } from '@/server/db';
import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { auth } from '@/server/auth';
import { optionalString, parseOrJsonError } from '@/server/zod-helpers';
import { clientIp } from '@/server/http/rate-limit';
import { adminSetSuspended } from '@/server/platform-user-admin';
import { REVENUE_ORDER } from '@/server/reports/revenue';

/**
 * GET    — return a full user profile (orders, wallet, loyalty, addresses, recent notifications)
 * PATCH  — limited admin patches: name, suspend/reinstate, adjust wallet. All audited.
 */

export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { id } = await params;
  const [u, orders, payments, wallet, loyalty, addresses, notifications, riderProfile] = await Promise.all([
    // DTO: never ship passwordHash / TOTP secrets to the browser.
    prisma.user.findUnique({
      where: { id },
      select: {
        id: true, name: true, email: true, phone: true, role: true, createdAt: true,
        suspendedAt: true, suspendedReason: true, deletedAt: true,
        totpEnabledAt: true, mustChangePassword: true, passwordHash: true,
      },
    }),
    prisma.order.findMany({
      where: { customerId: id },
      orderBy: { placedAt: 'desc' },
      take: 25,
      select: { id: true, code: true, status: true, total: true, placedAt: true, branch: { select: { restaurant: { select: { name: true, slug: true } } } } }
    }),
    // DTO: raw gateway payloads stay on the server.
    prisma.payment.findMany({
      where: { order: { customerId: id } }, orderBy: { createdAt: 'desc' }, take: 10,
      select: { id: true, orderId: true, method: true, status: true, amount: true, createdAt: true }
    }),
    prisma.wallet.findUnique({ where: { userId: id } }),
    prisma.loyaltyAccount.findUnique({ where: { userId: id } }),
    prisma.address.findMany({ where: { userId: id } }),
    prisma.notificationLog.findMany({
      where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 15,
      select: { id: true, channel: true, subject: true, template: true, status: true, createdAt: true }
    }),
    prisma.riderProfile.findUnique({
      where: { userId: id },
      select: { id: true, isOnline: true, pausedAt: true, vehicleType: true, vehicleNumber: true, totalDeliveries: true, totalEarnings: true, rating: true, _count: RATING_COUNT, branch: { select: { name: true } } }
    })
  ]);
  if (!u) return new Response('Not found', { status: 404 });

  const aggregate = await prisma.order.aggregate({
    where: { customerId: id, ...REVENUE_ORDER },
    _sum: { total: true },
    _count: true
  });

  const { passwordHash, ...safeUser } = u;
  return Response.json({
    user: { ...safeUser, hasPassword: !!passwordHash, totpEnrolled: !!u.totpEnabledAt },
    orders,
    payments,
    wallet,
    loyalty,
    addresses,
    notifications,
    riderProfile: riderProfile && { ...riderProfile, rating: earnedRating(riderProfile) },
    lifetime: { gmv: Number(aggregate._sum.total ?? 0), orderCount: aggregate._count }
  });
}

const PatchBody = z.object({
  name: optionalString(80),
  walletDelta: z.number().min(-100_000).max(100_000).optional(),
  walletNote: z.string().max(300).optional(),
  /** Made once per wallet change by the app: sending it again books nothing. */
  requestId: z.string().regex(/^[\w-]{16,64}$/).optional(),
  suspended: z.boolean().optional(),
  suspendReason: z.string().max(300).optional(),
  /** Riders only: stop the work, keep sign-in, pay and support. */
  pause: z.boolean().optional()
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const session = await auth();
  const { id } = await params;
  const data = parseOrJsonError(PatchBody, await req.json().catch(() => null));
  if (data instanceof Response) return data;

  const before = await prisma.user.findUnique({ where: { id }, select: { id: true, name: true, suspendedAt: true } });
  if (!before) return new Response('Not found', { status: 404 });
  const ip = clientIp(req);

  const enough = await prisma.$transaction(async (tx) => {
    if (data.walletDelta !== undefined && data.walletDelta !== 0) {
      // Atomic: an order paying from this wallet at the same moment must not be overwritten.
      const w = await tx.wallet.upsert({ where: { userId: id }, create: { userId: id }, update: {}, select: { id: true } });
      const moved = await tx.wallet.updateMany({
        where: { id: w.id, ...(data.walletDelta < 0 && { balance: { gte: -data.walletDelta } }) },
        data: { balance: { increment: data.walletDelta } }
      });
      if (moved.count === 0) return false;
      await tx.walletTransaction.create({
        data: {
          id: data.requestId,
          walletId: w.id,
          amount: data.walletDelta as any,
          type: 'ADJUSTMENT',
          note: data.walletNote ?? 'Adjusted by platform admin'
        }
      });
    }
    if (data.name) {
      await tx.user.update({ where: { id }, data: { name: data.name } });
    }
    return true;
  }).catch((e: unknown) => {
    // The row with this id exists, and the balance change above was rolled back.
    if (data.requestId && (e as { code?: string }).code === 'P2002') return 'repeated' as const;
    throw e;
  });
  if (enough === 'repeated') return Response.json({ ok: true, repeated: true, heldOrders: 0 });
  if (!enough) return new Response('Cannot go negative', { status: 400 });

  if (data.name && data.name !== before.name) {
    await audit('user.name.update', {
      actorId: gate.user.id,
      actorRole: gate.user.role,
      entityType: 'User',
      entityId: id,
      before: { name: before.name },
      after: { name: data.name },
      ipAddress: ip
    });
  }

  let heldOrders = 0;
  // Suspension goes through the shared admin action (self-lockout and
  // last-super-admin guards, session revocation, audit).
  if (data.suspended !== undefined) {
    const r = await adminSetSuspended(
      { id: gate.user.id, role: gate.user.role },
      id,
      data.suspended,
      data.suspendReason,
      { ip: clientIp(req), userAgent: req.headers.get('user-agent') },
      { pause: data.pause },
    );
    if (!r.ok) return Response.json({ error: r.message, code: r.error }, { status: r.status });
    heldOrders = r.heldOrders;
  }

  // Audit (each writes its own row; outside the txn so a logging hiccup can't
  // roll back the action).
  if (data.walletDelta !== undefined && data.walletDelta !== 0) {
    await audit(data.walletDelta >= 0 ? 'wallet.credit' : 'wallet.debit', {
      actorId: session?.user?.id,
      actorRole: session?.user?.role,
      entityType: 'User',
      entityId: id,
      after: { amount: data.walletDelta, note: data.walletNote ?? null },
      ipAddress: ip
    }).catch(() => {});
  }

  return Response.json({ ok: true, heldOrders });
}
