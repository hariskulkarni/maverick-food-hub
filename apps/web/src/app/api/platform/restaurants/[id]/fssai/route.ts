/**
 * POST /api/platform/restaurants/[id]/fssai — the platform team records a
 * branch's FSSAI number and expiry (applications and older restaurants that
 * were created before the number was compulsory).
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { auth } from '@/server/auth';
import { clientIp } from '@/server/http/client-ip';
import { parseOrJsonError } from '@/server/zod-helpers';
import { fssaiBlocker } from '@/server/food-license';

const Body = z.object({
  branchId: z.string().min(1),
  number: z.string().max(40).transform((v) => v.replace(/\s+/g, '')),
  expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the expiry date'),
}).superRefine((v, ctx) => {
  const why = fssaiBlocker(v.number, v.expiresOn);
  if (why) ctx.addIssue({ code: 'custom', path: ['number'], message: why });
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const session = await auth();
  const { id } = await params;
  const body = parseOrJsonError(Body, await req.json().catch(() => null));
  if (body instanceof Response) return body;
  const before = await prisma.branch.findFirst({
    where: { id: body.branchId, restaurantId: id },
    select: { id: true, fssaiLicenseNumber: true, fssaiExpiresOn: true },
  });
  if (!before) return new Response('Branch not found', { status: 404 });
  const after = { fssaiLicenseNumber: body.number, fssaiExpiresOn: new Date(body.expiresOn) };
  await prisma.branch.update({ where: { id: before.id }, data: after });
  await audit('restaurant.settings.update', {
    actorId: session?.user?.id,
    actorRole: session?.user?.role,
    restaurantId: id,
    entityType: 'Branch',
    entityId: before.id,
    before,
    after,
    ipAddress: clientIp(req.headers),
  });
  return Response.json({ ok: true });
}
