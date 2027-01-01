import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { signupBody } from '@/server/http/signup-guard';
import { legacyPhoneForms, toIndianMobileE164 } from '@/server/phone';
import { parseOrJsonError } from '@/server/zod-helpers';

const BAD_PHONE = 'Enter a valid 10-digit Indian mobile number.';

const Body = z.object({
  restaurantId: z.string().max(60).optional(),    // optional hint only
  name: z.string().trim().min(2, 'Please enter your name.').max(120, 'Please shorten your name.'),
  phone: z.string().min(8, BAD_PHONE).max(20, BAD_PHONE),
  vehicleType: z.string().max(40).default('BIKE'),
  vehicleNumber: z.string().max(40, 'Please check the vehicle number.').optional(),
  preferredZone: z.string().max(200).optional(),
  notes: z.string().max(2000, 'Please shorten your note.').optional()
});

export async function POST(req: NextRequest) {
  const input = await signupBody(req, 'signup-rider');
  if (input instanceof Response) return input;

  const parsed = parseOrJsonError(Body, input.body);
  if (parsed instanceof Response) return parsed;
  const phone = toIndianMobileE164(parsed.phone);
  if (!phone) return Response.json({ error: BAD_PHONE }, { status: 400 });
  const data = { ...parsed, phone };
  // Older applications kept the number exactly as it was typed.
  const existing = await prisma.riderApplication.findFirst({
    where: { phone: { in: [phone, ...legacyPhoneForms(parsed.phone)] } },
    orderBy: { createdAt: 'desc' },
  });
  // Same answer as a new application: anyone can type any number here, so it must not say
  // who rides for us. The applicant sees the real status at /rider/login, after a code.
  if (existing && existing.status !== 'REJECTED') return Response.json({ status: 'PENDING' });
  // A REJECTED applicant may re-apply: phone is unique, so reopen their row
  // (fresh details, back to PENDING) instead of a create that would 500.
  const app = existing
    ? await prisma.riderApplication.update({
        where: { id: existing.id },
        data: { ...data, status: 'PENDING', reviewedById: null, reviewedAt: null, rejectedReason: null, createdAt: new Date() },
      })
    : await prisma.riderApplication.create({ data });
  return Response.json({ status: app.status });
}
