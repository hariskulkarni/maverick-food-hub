/**
 * Super-admin: revoke a SignupBonusGrant (fraud / abuse remediation).
 *
 *   POST /api/platform/signup-bonus/grants/[id]/revoke
 *     body: { reason: string }
 *
 * Sets revokedAt + revokedReason, writes a REVOKE ledger row with a negative
 * delta equal to the still-unused balance, and audits the action.
 */
import { NextRequest } from 'next/server';
import { parseJsonBody } from '@/server/http/validate';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { audit } from '@/server/audit';
import { requireSuperAdminApi } from '@/server/api-auth';
import { clientIp } from '@/server/http/client-ip';

const Body = z.object({
  reason: z.string().min(2).max(500)
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSuperAdminApi();
  if (session instanceof Response) return session;
  const { id } = await params;
  const input = await parseJsonBody(req, Body);
  if (!input.ok) return input.response;
  const { reason } = input.data;

  const grant = await (prisma as any).signupBonusGrant.findUnique({ where: { id } });
  if (!grant) return new Response('Grant not found', { status: 404 });
  if (grant.revokedAt) return new Response('Already revoked', { status: 409 });

  const remaining = Math.max(0, Number(grant.totalAmount) - Number(grant.usedAmount));

  const updated = await prisma.$transaction(async (tx: any) => {
    const revokedAt = new Date();
    const { count } = await tx.signupBonusGrant.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt, revokedReason: reason }
    });
    if (count === 0) return null;
    await tx.signupBonusLedger.create({
      data: {
        grantId: id,
        orderId: null,
        kind: 'REVOKE',
        delta: (-remaining) as any,
        note: `Revoked by super-admin — ${reason}`
      }
    });
    return { revokedAt };
  });
  if (!updated) return new Response('Already revoked', { status: 409 });

  await audit('signup_bonus.revoked' as any, {
    actorId: session.user.id,
    actorRole: session.user.role,
    entityType: 'SignupBonusGrant',
    entityId: id,
    before: { revokedAt: null },
    after: { revokedAt: updated.revokedAt, revokedReason: reason, voidedAmount: remaining },
    ipAddress: clientIp(req.headers) ?? null,
    userAgent: req.headers.get('user-agent') ?? null
  });

  return Response.json({ ok: true, voidedAmount: remaining });
}
