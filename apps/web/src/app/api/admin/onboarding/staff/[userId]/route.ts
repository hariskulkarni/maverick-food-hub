/**
 * PATCH  /api/admin/onboarding/staff/[userId] — { role: KITCHEN | ADMIN }
 * DELETE /api/admin/onboarding/staff/[userId] — remove access to this restaurant
 * Both sign the person out everywhere. Rules: src/server/staff-team.ts.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { audit } from '@/server/audit';
import { parseOrJsonError } from '@/server/zod-helpers';
import { onboardingAdminScope, auditMeta } from '@/server/onboarding-auth';
import { updateStaffAccess } from '@/server/staff-team';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ userId: string }> };
const Body = z.object({ role: z.enum(['KITCHEN', 'ADMIN']) });

async function change(req: NextRequest, { params }: Ctx, readRole: () => Promise<'KITCHEN' | 'ADMIN' | null | Response>) {
  const scope = await onboardingAdminScope();
  if (scope instanceof Response) return scope;
  const role = await readRole();
  if (role instanceof Response) return role;
  const { userId } = await params;
  const r = await updateStaffAccess(scope.restaurant.id, scope.session.user.id, userId, role);
  if (!r.ok) return Response.json({ error: r.error }, { status: r.status });
  await audit('user.role.change', {
    actorId: scope.session.user.id,
    actorRole: scope.session.user.role,
    restaurantId: scope.restaurant.id,
    entityType: 'User',
    entityId: userId,
    before: { role: r.before },
    after: role ? { role } : { accessRemoved: true },
    ...auditMeta(req),
  });
  return Response.json({ ok: true });
}

export const PATCH = (req: NextRequest, ctx: Ctx) =>
  change(req, ctx, async () => {
    const body = parseOrJsonError(Body, await req.json().catch(() => null));
    return body instanceof Response ? body : body.role;
  });

export const DELETE = (req: NextRequest, ctx: Ctx) => change(req, ctx, async () => null);
