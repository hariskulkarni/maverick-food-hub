/**
 * PATCH /api/platform/rider-referrals/[id]
 *
 * Advance a rider referral through its lifecycle:
 *   PENDING → SIGNED_UP → QUALIFIED → REWARDED
 *
 * Only forward moves along the ladder are allowed (no skipping backward). When
 * a referral reaches REWARDED, the referrer's bonus is credited to their
 * lifetime earnings exactly once — guarded inside a transaction on the status
 * so a double-submit can't pay twice. `qualifiedAt` / `rewardedAt` are stamped
 * on the respective transitions and every change is audited.
 *
 * Optionally accepts `bonusAmount` to set/override the payout before rewarding.
 */
import { NextRequest } from 'next/server';
import { parseJsonBody } from '@/server/http/validate';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { findUserByPhone } from '@/server/user-lookup';
import { can } from '@/server/permissions';
import { forbidden, requireCapabilityApi } from '@/server/api-auth';
import { auth } from '@/server/auth';
import { audit } from '@/server/audit';
import { RiderReferralStatus } from '@prisma/client';
import { clientIp } from '@/server/http/client-ip';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({
  status: z.nativeEnum(RiderReferralStatus),
  bonusAmount: z.number().min(0).max(100000).optional()
});

// Lifecycle order — index gives the rung. A move is valid only if it advances.
const ORDER: RiderReferralStatus[] = ['PENDING', 'SIGNED_UP', 'QUALIFIED', 'REWARDED'];

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireCapabilityApi('riders:write');
  if (gate instanceof Response) return gate;
  const session = await auth();
  const { id } = await params;
  const input = await parseJsonBody(req, Body);
  if (!input.ok) return input.response;
  const body = input.data;
  // Paying the bonus, or changing how much it is, moves money.
  if ((body.status === 'REWARDED' || body.bonusAmount !== undefined) && !can(gate.user.role, 'finance:write')) {
    return forbidden('Only a super admin can pay or change a referral bonus.');
  }

  const ref = await prisma.riderReferral.findUnique({ where: { id } });
  if (!ref) return new Response('Not found', { status: 404 });

  const fromIdx = ORDER.indexOf(ref.status);
  const toIdx = ORDER.indexOf(body.status);
  if (toIdx <= fromIdx) {
    return Response.json(
      { ok: false, message: `Cannot move a referral from ${ref.status} to ${body.status}.` },
      { status: 400 }
    );
  }

  if (body.status === 'REWARDED') {
    const joined = ref.refereePhone ? await findUserByPhone(ref.refereePhone, 'RIDER') : null;
    const approved = joined && (await prisma.riderProfile.findFirst({ where: { userId: joined.id, approvedAt: { not: null } }, select: { id: true } }));
    if (!approved) {
      return Response.json({ ok: false, message: 'This person is not an approved rider yet, so the bonus cannot be paid.' }, { status: 409 });
    }
  }

  const now = new Date();
  const bonus = body.bonusAmount ?? Number(ref.bonusAmount);
  const ip = clientIp(req.headers);

  // When advancing to REWARDED, atomically pay the referrer once. The guard
  // `status: { not: 'REWARDED' }` ensures a concurrent/double request can't
  // double-credit.
  let credited = 0;
  try {
  await prisma.$transaction(async (tx) => {
    if (body.status === 'REWARDED') {
      // P1-13: a referee phone is paid out at most once across all referrers.
      if (ref.refereePhone) {
        const paid = await tx.riderReferral.count({
          where: { refereePhone: ref.refereePhone, status: 'REWARDED', NOT: { id } }
        });
        if (paid > 0) throw new Response('This referee has already been rewarded on another referral', { status: 409 });
      }
      const res = await tx.riderReferral.updateMany({
        where: { id, status: { not: 'REWARDED' } },
        data: {
          status: 'REWARDED',
          bonusAmount: bonus as any,
          rewardedAt: now,
          // If we skipped QUALIFIED, stamp it now so the record is coherent.
          qualifiedAt: ref.qualifiedAt ?? now
        }
      });
      if (res.count === 1 && bonus > 0) {
        await tx.riderProfile.update({
          where: { id: ref.referrerId },
          data: { totalEarnings: { increment: bonus as any } }
        });
        credited = bonus;
      }
    } else {
      await tx.riderReferral.update({
        where: { id },
        data: {
          status: body.status,
          ...(body.bonusAmount !== undefined ? { bonusAmount: bonus as any } : {}),
          ...(body.status === 'QUALIFIED' && !ref.qualifiedAt ? { qualifiedAt: now } : {})
        }
      });
    }
  });
  } catch (e) {
    if (e instanceof Response) return e;
    throw e;
  }

  await audit('rider.referral.advance', {
    actorId: session?.user?.id,
    actorRole: session?.user?.role,
    entityType: 'RiderReferral',
    entityId: id,
    before: { status: ref.status },
    after: { status: body.status, bonusCredited: credited },
    ipAddress: ip
  }).catch(() => {});

  return Response.json({ ok: true, status: body.status, bonusCredited: credited });
}
