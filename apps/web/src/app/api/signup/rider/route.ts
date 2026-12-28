import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { rateLimit } from '@/server/http/rate-limit';
import { legacyPhoneForms, toIndianMobileE164 } from '@/server/phone';
import { parseOrJsonError } from '@/server/zod-helpers';

const Body = z.object({
  restaurantId: z.string().optional(),    // optional hint only
  name: z.string().min(2),
  phone: z.string().min(8).max(20),
  vehicleType: z.string().default('BIKE'),
  vehicleNumber: z.string().optional(),
  preferredZone: z.string().optional(),
  notes: z.string().optional()
});

export async function POST(req: NextRequest) {
  const rl = await rateLimit(req, { name: 'signup-rider', limit: 5, windowMs: 600_000 });
  if (!rl.ok) return rl.response;

  const parsed = parseOrJsonError(Body, await req.json());
  if (parsed instanceof Response) return parsed;
  const phone = toIndianMobileE164(parsed.phone);
  if (!phone) return new Response('Enter a valid 10-digit Indian mobile number.', { status: 400 });
  const data = { ...parsed, phone };
  // Older applications kept the number exactly as it was typed.
  const existing = await prisma.riderApplication.findFirst({
    where: { phone: { in: [phone, ...legacyPhoneForms(parsed.phone)] } },
    orderBy: { createdAt: 'desc' },
  });
  if (existing) {
    if (existing.status === 'PENDING') return new Response('You already applied — check back soon', { status: 409 });
    if (existing.status === 'APPROVED') return new Response('You are already approved — sign in at /login', { status: 409 });
  }
  // A REJECTED applicant may re-apply: phone is unique, so reopen their row
  // (fresh details, back to PENDING) instead of a create that would 500.
  const app = existing
    ? await prisma.riderApplication.update({
        where: { id: existing.id },
        data: { ...data, status: 'PENDING', reviewedById: null, reviewedAt: null, rejectedReason: null, createdAt: new Date() },
      })
    : await prisma.riderApplication.create({ data });
  return Response.json({ id: app.id, status: app.status });
}
