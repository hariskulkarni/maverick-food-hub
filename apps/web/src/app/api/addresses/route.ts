import { NextRequest } from 'next/server';
import { z } from 'zod';
import { auth } from '@/server/auth';
import { prisma } from '@/server/db';
import { validatePinCode } from '@/lib/onboarding/validators';
import { parseOrJsonError } from '@/server/zod-helpers';

const Body = z.object({
  label: z.string().min(1).max(40),
  line1: z.string().min(2).max(200),
  line2: z.string().max(200).optional(),
  city: z.string().min(1).max(60),
  state: z.string().max(60).optional(),
  postalCode: z.string().trim().max(12),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  isDefault: z.boolean().optional()
});

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return new Response('Unauthorized', { status: 401 });
  const parsed = parseOrJsonError(Body, await req.json().catch(() => null));
  if (parsed instanceof Response) return parsed;
  const data = parsed;
  const badPin = validatePinCode(data.postalCode);
  if (badPin) return Response.json({ error: badPin, message: badPin }, { status: 400 });
  if (data.isDefault) {
    await prisma.address.updateMany({ where: { userId: session.user.id, isDefault: true }, data: { isDefault: false } });
  }
  const a = await prisma.address.create({ data: { userId: session.user.id, ...data } });
  return Response.json(a);
}
