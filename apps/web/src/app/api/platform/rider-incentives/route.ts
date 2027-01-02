/**
 * Rider incentive slabs — "complete N deliveries in a period → flat bonus".
 *   GET  — list all slabs (newest first).
 *   POST — create a slab.
 */
import { NextRequest } from 'next/server';
import { badPeriod, parseJsonBody } from '@/server/http/validate';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { requireSuperAdminApi } from '@/server/api-auth';
import { auth } from '@/server/auth';
import { audit } from '@/server/audit';
import { clientIp } from '@/server/http/client-ip';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function serialize(i: any) {
  return {
    id: i.id,
    title: i.title,
    description: i.description,
    period: i.period,
    targetDeliveries: i.targetDeliveries,
    bonusAmount: Number(i.bonusAmount),
    startsAt: i.startsAt,
    endsAt: i.endsAt,
    isActive: i.isActive,
    createdAt: i.createdAt
  };
}

export async function GET() {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const incentives = await prisma.riderIncentive.findMany({ orderBy: { createdAt: 'desc' } });
  return Response.json({ incentives: incentives.map(serialize) });
}

const CreateBody = z.object({
  title: z.string().min(2).max(120),
  description: z.string().max(500).optional().nullable(),
  period: z.enum(['DAILY', 'WEEKLY']),
  targetDeliveries: z.number().int().min(1).max(1000),
  bonusAmount: z.number().min(0).max(100_000),
  startsAt: z.string().datetime().optional().nullable(),
  endsAt: z.string().datetime().optional().nullable(),
  isActive: z.boolean().optional(),
  /** Made once per new target by the app: sending it again makes no second one. */
  requestId: z.string().regex(/^[\w-]{16,64}$/).optional()
});

export async function POST(req: NextRequest) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const session = await auth();
  const input = await parseJsonBody(req, CreateBody);
  if (!input.ok) return input.response;
  const data = input.data;

  const startsAt = data.startsAt ? new Date(data.startsAt) : new Date();
  const endsAt = data.endsAt ? new Date(data.endsAt) : null;
  const bad = badPeriod(startsAt, endsAt);
  if (bad) return bad;

  if (data.requestId) {
    const made = await prisma.riderIncentive.findUnique({ where: { id: data.requestId } });
    if (made) return Response.json(serialize(made));
  }

  const created = await prisma.riderIncentive.create({
    data: {
      id: data.requestId,
      title: data.title,
      description: data.description ?? null,
      period: data.period,
      targetDeliveries: data.targetDeliveries,
      bonusAmount: data.bonusAmount as any,
      startsAt,
      endsAt,
      isActive: data.isActive ?? true
    }
  });

  await audit('rider.incentive.create', {
    actorId: session?.user?.id,
    actorRole: session?.user?.role,
    entityType: 'RiderIncentive',
    entityId: created.id,
    after: serialize(created),
    ipAddress: clientIp(req.headers) ?? null,
    userAgent: req.headers.get('user-agent') ?? null
  });

  return Response.json(serialize(created), { status: 201 });
}
