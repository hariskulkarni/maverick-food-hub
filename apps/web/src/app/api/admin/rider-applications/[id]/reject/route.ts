import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { tenantAdminOrError } from '@/server/tenancy';
import { parseOrJsonError } from '@/server/zod-helpers';

const Body = z.object({ reason: z.string().optional() }).optional();

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const { id } = await params;
  const body = parseOrJsonError(Body, await req.json().catch(() => undefined));
  if (body instanceof Response) return body;
  const app = await prisma.riderApplication.findUnique({ where: { id } });
  if (!app || app.restaurantId !== restaurant.id) return new Response('Not found', { status: 404 });
  await prisma.riderApplication.update({
    where: { id },
    data: { status: 'REJECTED', reviewedAt: new Date(), rejectedReason: body?.reason }
  });
  return Response.json({ ok: true });
}
