import { NextRequest } from 'next/server';
import { z } from 'zod';
import { RATING_COUNT, earnedRating } from '@/server/active-rider';
import { prisma } from '@/server/db';
import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { requestMeta } from '@/server/http/client-ip';
import { parseOrJsonError } from '@/server/zod-helpers';

export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { id } = await params;
  const profile = await prisma.riderProfile.findUnique({
    where: { id },
    include: { _count: RATING_COUNT, user: { select: { id: true, name: true, phone: true, suspendedAt: true, deletedAt: true } }, branch: { select: { id: true, name: true } } }
  });
  if (!profile) return new Response('Not found', { status: 404 });

  const thirty = new Date(Date.now() - 30 * 86_400_000);
  const [recent, earningsAgg, ratingHistory] = await Promise.all([
    prisma.riderAssignment.findMany({
      where: { riderId: id },
      orderBy: { assignedAt: 'desc' },
      take: 25,
      include: { order: { select: { id: true, code: true, branch: { select: { restaurant: { select: { name: true } } } } } } }
    }),
    prisma.riderAssignment.aggregate({
      where: { riderId: id, status: 'DELIVERED', deliveredAt: { gte: thirty }, order: { isTest: false } },
      _sum: { earningsAmt: true, tipAmt: true, baseEarningsAmt: true, bonusAmt: true },
      _count: true,
      _avg: { customerRating: true }
    }),
    prisma.riderAssignment.findMany({
      where: { riderId: id, customerRating: { not: null }, deliveredAt: { gte: thirty } },
      select: { customerRating: true, customerComment: true, deliveredAt: true },
      orderBy: { deliveredAt: 'desc' },
      take: 10
    })
  ]);

  const { expoPushToken: _token, ...safeProfile } = profile;
  return Response.json({ profile: { ...safeProfile, rating: earnedRating(profile) }, recent, earnings30d: earningsAgg, ratingHistory });
}

const PatchBody = z.object({
  earningsBonus: z.number().min(-100_000).max(100_000).optional(),
  bonusReason: z.string().max(300).optional(),
  approve: z.boolean().optional()
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { id } = await params;
  const parsed = parseOrJsonError(PatchBody, await req.json().catch(() => null));
  if (parsed instanceof Response) return parsed;
  const data = parsed;
  const before = await prisma.riderProfile.findUnique({ where: { id }, select: { userId: true, approvedAt: true, totalEarnings: true } });
  if (!before) return new Response('Not found', { status: 404 });
  const who = { actorId: gate.user.id, actorRole: gate.user.role, entityType: 'RiderProfile', entityId: id, ...requestMeta(req.headers) };

  if (data.earningsBonus !== undefined && data.earningsBonus !== 0) {
    const after = await prisma.riderProfile.update({
      where: { id },
      data: { totalEarnings: { increment: data.earningsBonus as any } },
      select: { totalEarnings: true }
    });
    await audit('rider.earnings.adjust', {
      ...who,
      before: { totalEarnings: Number(before.totalEarnings) },
      after: { totalEarnings: Number(after.totalEarnings), amount: data.earningsBonus, reason: data.bonusReason ?? null }
    });
    await prisma.notificationLog.create({
      data: {
        userId: before.userId,
        channel: 'PUSH',
        to: 'admin-audit',
        subject: `Earnings ${data.earningsBonus > 0 ? '+' : ''}₹${data.earningsBonus}`,
        body: data.bonusReason ?? 'Admin earnings adjustment',
        template: 'admin.rider.earnings',
        status: 'SENT',
        sentAt: new Date()
      }
    });
  }
  if (data.approve && !before.approvedAt) {
    await prisma.riderProfile.update({ where: { id }, data: { approvedAt: new Date(), approvedById: gate.user.id } });
    await audit('rider.approve', who);
  }
  return Response.json({ ok: true });
}
