import { NextRequest } from 'next/server';
import { parseJsonBody } from '@/server/http/validate';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { tenantAdminOrError } from '@/server/tenancy';
import { validateIndianPhone, validatePinCode } from '@/lib/onboarding/validators';

const Body = z.object({
  name: z.string().trim().min(2).max(80),
  line1: z.string().trim().min(2).max(200),
  city: z.string().trim().min(1).max(80),
  state: z.string().max(80).optional(),
  postalCode: z.string().trim().max(20),
  phone: z.string().trim().max(40).optional(),
  email: z.string().email().optional().or(z.literal('').transform(() => undefined)),
  taxRatePct: z.number().min(0).max(50).default(5),
  baseDeliveryFee: z.number().min(0).max(5000).default(40),
  perKmDeliveryFee: z.number().min(0).max(500).default(8),
  serviceRadiusKm: z.number().min(0).max(100).default(7)
});

function slugify(s: string) {
  return s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export async function POST(req: NextRequest) {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const input = await parseJsonBody(req, Body);
  if (!input.ok) return input.response;
  const data = input.data;
  const wrong = validatePinCode(data.postalCode) ?? validateIndianPhone(data.phone);
  if (wrong) return Response.json({ error: wrong, message: wrong }, { status: 400 });
  let slug = `${restaurant.slug}-${slugify(data.name)}`;
  let n = 0;
  while (await prisma.branch.findUnique({ where: { slug } })) { n++; slug = `${restaurant.slug}-${slugify(data.name)}-${n}`; }
  const branch = await prisma.branch.create({
    data: {
      restaurantId: restaurant.id,
      slug,
      name: `${restaurant.name} — ${data.name}`,
      line1: data.line1,
      city: data.city,
      state: data.state,
      postalCode: data.postalCode,
      phone: data.phone,
      email: data.email,
      taxRatePct: data.taxRatePct,
      baseDeliveryFee: data.baseDeliveryFee as any,
      perKmDeliveryFee: data.perKmDeliveryFee as any,
      serviceRadiusKm: data.serviceRadiusKm,
      hours: { create: Array.from({ length: 7 }).map((_, i) => ({ dayOfWeek: i, openMin: 11 * 60, closeMin: 23 * 60 })) }
    }
  });
  return Response.json(branch);
}
