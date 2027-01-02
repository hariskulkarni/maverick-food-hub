/**
 * POST { minutes, reason } pauses one branch and DELETE ends that pause, for a super admin in the staff app. Same pause as the
 * restaurant's own (api/admin/branch/[id]/pause), and the audit log keeps who did it.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { branchOrdering, isPaused, pauseBranch, unpauseBranch } from '@/server/branch-pause';
import { prisma } from '@/server/db';
import { requestMeta } from '@/server/http/client-ip';
import { jsonError, parseJsonBody } from '@/server/http/validate';

export const dynamic = 'force-dynamic';

const Body = z.object({
  minutes: z.union([z.literal(15), z.literal(30), z.literal(60), z.null()]),
  reason: z.string().trim().min(3).max(200)
});
type Ctx = { params: Promise<{ id: string; branchId: string }> };

async function open(ctx: Ctx) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { id, branchId } = await ctx.params;
  const branch = await prisma.branch.findFirst({ where: { id: branchId, restaurantId: id }, select: { id: true, isActive: true } });
  if (!branch) return jsonError('Branch not found.', 404);
  const now = await branchOrdering(branch);
  return { gate, id, branchId, isOpen: now.open, paused: !now.open && now.paused };
}

const record = (o: Exclude<Awaited<ReturnType<typeof open>>, Response>, req: NextRequest, after: object) =>
  audit('restaurant.settings.update', {
    actorId: o.gate.user.id, actorRole: o.gate.user.role, restaurantId: o.id, entityType: 'Branch', entityId: o.branchId,
    ...requestMeta(req.headers), before: { paused: o.paused }, after
  });

export async function POST(req: NextRequest, ctx: Ctx) {
  const o = await open(ctx);
  if (o instanceof Response) return o;
  const input = await parseJsonBody(req, Body);
  if (!input.ok) return input.response;
  // The end of a pause would open a branch that its restaurant switched off.
  if (!o.isOpen && !o.paused) return jsonError('This branch is switched off in its settings, so there is nothing to pause.', 409);
  await pauseBranch(o.branchId, input.data.minutes, input.data.reason);
  await record(o, req, { paused: true, ...input.data });
  return Response.json({ ok: true, ...(await isPaused(o.branchId)) });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const o = await open(ctx);
  if (o instanceof Response) return o;
  if (!o.paused) return jsonError(o.isOpen ? 'This branch is not paused.' : 'This branch is switched off in its settings. Only its restaurant can switch it on.', 409);
  await unpauseBranch(o.branchId);
  await record(o, req, { paused: false });
  return Response.json({ ok: true, paused: false });
}
