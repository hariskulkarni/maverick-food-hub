/**
 * Customer address book — list + create.
 *
 * Auth: any signed-in user; the address is scoped to `session.user.id`.
 * The legacy `/api/addresses` endpoints still exist for the old form; this
 * namespace is what the new picker-based UI talks to.
 */

import { NextRequest } from 'next/server';
import { z } from 'zod';
import { auth } from '@/server/auth';
import { prisma } from '@/server/db';
import { validatePinCode } from '@/lib/onboarding/validators';
import { optionalString } from '@/server/zod-helpers';

// Per-user data: never cache the response anywhere (browser, proxy, CDN). This
// guarantees a second device always pulls the freshest address list.
export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store, max-age=0, must-revalidate' } as const;

const CreateBody = z.object({
  label: z.string().min(1).max(40),
  line1: z.string().min(2).max(200),
  line2: z.string().max(200).optional().nullable(),
  city: z.string().min(1).max(60),
  state: z.string().max(60).optional().nullable(),
  postalCode: z.string().trim().max(12),
  country: optionalString(2),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  landmark: z.string().max(120).optional().nullable(),
  floor: z.string().max(40).optional().nullable(),
  instructions: z.string().max(300).optional().nullable(),
  labelType: z.enum(['HOME', 'WORK', 'OTHER']).optional().nullable(),
  labelName: z.string().max(40).optional().nullable(),
  isDefault: z.boolean().optional()
});

export async function GET() {
  const session = await auth();
  if (!session?.user) return new Response('Unauthorized', { status: 401 });
  const list = await prisma.address.findMany({
    where: { userId: session.user.id },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }]
  });
  return Response.json(list, { headers: NO_STORE });
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return new Response('Unauthorized', { status: 401 });
  const parsed = CreateBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: 'invalid', issues: parsed.error.flatten() }, { status: 400 });
  }
  const data = parsed.data;
  const badPin = validatePinCode(data.postalCode);
  if (badPin) return Response.json({ error: badPin, message: badPin }, { status: 400 });

  const created = await prisma.$transaction(async (tx) => {
    if (data.isDefault) {
      await tx.address.updateMany({
        where: { userId: session.user.id, isDefault: true },
        data: { isDefault: false }
      });
    }
    return tx.address.create({
      data: {
        userId: session.user.id,
        label: data.label,
        line1: data.line1,
        line2: data.line2 || null,
        city: data.city,
        state: data.state || null,
        postalCode: data.postalCode,
        country: data.country || 'IN',
        latitude: data.latitude ?? null,
        longitude: data.longitude ?? null,
        landmark: data.landmark?.trim() || null,
        floor: data.floor?.trim() || null,
        instructions: data.instructions?.trim() || null,
        labelType: data.labelType ?? null,
        // A custom name only makes sense for OTHER.
        labelName: data.labelType === 'OTHER' ? data.labelName?.trim() || null : null,
        isDefault: !!data.isDefault
      }
    });
  });

  return Response.json(created);
}
