import { NextRequest } from 'next/server';
import { z } from 'zod';
import argon2 from 'argon2';
import { prisma } from '@/server/db';
import { Role, RestaurantStatus } from '@prisma/client';
import { signupBody } from '@/server/http/signup-guard';
import { findUserByEmail } from '@/server/user-lookup';
import { imageRef, parseOrJsonError } from '@/server/zod-helpers';
import { fssaiBlocker } from '@/server/food-license';
import { claimSignupUploads } from '@/server/signup-uploads';
import { validateFssai, validateIndianPhone, validateIndiaLatLng, validatePinCode } from '@/lib/onboarding/validators';

const HoursDay = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  openMin:   z.number().int().min(0).max(24 * 60),
  closeMin:  z.number().int().min(0).max(24 * 60),
  closed:    z.boolean().optional()
});

const MenuItem = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(2000).optional().or(z.literal('').transform(() => undefined)),
  price: z.number().nonnegative(),
  isVeg: z.boolean().optional(),
  imageUrl: imageRef.optional()
});

const Body = z.object({
  // Owner
  ownerName: z.string().min(2).max(120),
  ownerEmail: z.string().trim().toLowerCase().email().max(254),
  ownerPassword: z.string().min(12).max(200), // same minimum as every other password path

  // Restaurant
  restaurantName: z.string().min(2).max(120),
  cuisine: z.string().max(120).optional(),
  tagline: z.string().max(300).optional(),
  description: z.string().max(5000).optional(),
  contactEmail: z.string().email().optional().or(z.literal('').transform(() => undefined)),
  contactPhone: z.string().max(40).optional(),
  logoUrl: imageRef.optional(),
  coverImageUrl: imageRef.optional(),

  // Branch
  branchName: z.string().min(2).max(120),
  line1: z.string().min(2).max(300),
  city: z.string().min(1).max(120),
  state: z.string().max(120).optional(),
  postalCode: z.string().min(3).max(12),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),

  // Food licence of this branch; the rule itself is checked below.
  fssaiLicenseNumber: z.string().transform((v) => v.replace(/\s+/g, '')),
  fssaiExpiresOn: z.string(),

  // Hours (optional — defaults to 11–23 every day)
  hours: z.array(HoursDay).length(7).optional(),

  // Partner terms: the exact version shown on the form, stored with the time.
  acceptPartnerTerms: z.literal(true, { message: 'Please accept the partner terms to continue.' }),
  partnerTermsVersion: z.string().trim().min(1).max(40),

  // First-menu items
  menuItems: z.array(MenuItem).max(100)
}).superRefine((d, ctx) => {
  // The same rules as stepErrors() in the signup form.
  const put = (field: string, message: string | null) => {
    if (message) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message });
  };
  put('contactPhone', validateIndianPhone(d.contactPhone, { required: true }));
  put('postalCode', validatePinCode(d.postalCode));
  if (d.latitude != null || d.longitude != null) put('coords', validateIndiaLatLng(d.latitude, d.longitude));
  const day = new Date(d.fssaiExpiresOn);
  const realDay = !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === d.fssaiExpiresOn;
  put(validateFssai(d.fssaiLicenseNumber) ? 'fssaiLicenseNumber' : 'fssaiExpiresOn', fssaiBlocker(d.fssaiLicenseNumber, realDay ? day : null));
  if (d.hours?.every((h) => h.closed)) put('hours', 'Open at least one day a week.');
  else if (d.hours?.some((h) => !h.closed && h.closeMin === h.openMin)) put('hours', 'Opening and closing time can\'t be the same.');
  if (!d.menuItems.some((m) => m.name.trim() && m.price > 0)) put('menuItems', 'Add at least one dish with a name and a price above ₹0.');
});

function slugify(s: string) {
  return s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export async function POST(req: NextRequest) {
  const input = await signupBody(req, 'signup-restaurant');
  if (input instanceof Response) return input;

  const parsed = parseOrJsonError(Body, input.body);
  if (parsed instanceof Response) return parsed;
  const data = parsed;

  // C8: this is a PUBLIC, unauthenticated route. If the email already belongs to
  // any user — including an existing ADMIN — refuse. Previously an existing ADMIN
  // fell through to the update branch below and had their password hash replaced
  // by an unauthenticated caller (full account takeover). Adding a second
  // restaurant for an existing admin is an authenticated operation handled by the
  // platform wizard (src/app/api/platform/restaurants/wizard/route.ts), not here.
  const existing = await findUserByEmail(data.ownerEmail);
  if (existing) {
    return new Response('That email is already in use', { status: 409 });
  }

  // Unique restaurant slug
  const baseSlug = slugify(data.restaurantName) || 'restaurant'; // a Hindi or Telugu name has no a-z letters
  let slug = baseSlug;
  let n = 0;
  while (await prisma.restaurant.findUnique({ where: { slug } })) { n++; slug = `${baseSlug}-${n}`; }

  const branchSlug = `${slug}-${slugify(data.branchName)}`;

  const passwordHash = await argon2.hash(data.ownerPassword);

  // Build hours: convert closed days to openMin=closeMin=0, default to 11–23 if none supplied.
  const hoursCreate = (data.hours ?? Array.from({ length: 7 }).map((_, i) => ({ dayOfWeek: i, openMin: 11 * 60, closeMin: 23 * 60, closed: false }))).map((h) => ({
    dayOfWeek: h.dayOfWeek,
    openMin:   h.closed ? 0 : h.openMin,
    closeMin:  h.closed ? 0 : h.closeMin
  }));

  const pictures = await claimSignupUploads([data.logoUrl, data.coverImageUrl, ...data.menuItems.map((m) => m.imageUrl)], slug);

  // All or nothing: a half-made signup would leave an account whose email can
  // never sign up again. P2002 = the same email or slug was taken meanwhile.
  const restaurant = await prisma.$transaction(async (tx) => {
    // `existing` is guaranteed null here (the guard above 409s otherwise), so this
    // only ever creates a brand-new owner — never mutates an existing account.
    const owner = await tx.user.create({
      data: { email: data.ownerEmail, name: data.ownerName, passwordHash, role: Role.ADMIN }
    });

    const created = await tx.restaurant.create({
      data: {
        slug,
        name: data.restaurantName,
        cuisine: data.cuisine,
        tagline: data.tagline,
        description: data.description,
        contactEmail: data.contactEmail,
        contactPhone: data.contactPhone,
        logoUrl: pictures.url(data.logoUrl),
        coverImageUrl: pictures.url(data.coverImageUrl),
        ownerUserId: owner.id,
        status: RestaurantStatus.PENDING,
        partnerTermsVersion: data.partnerTermsVersion,
        partnerTermsAcceptedAt: new Date(),
        members: { create: { userId: owner.id, role: Role.ADMIN } },
        branches: {
          create: {
            slug: branchSlug,
            name: `${data.restaurantName} — ${data.branchName}`,
            line1: data.line1,
            city: data.city,
            state: data.state,
            postalCode: data.postalCode,
            country: 'IN',
            latitude: data.latitude ?? undefined,
            longitude: data.longitude ?? undefined,
            fssaiLicenseNumber: data.fssaiLicenseNumber,
            fssaiExpiresOn: new Date(data.fssaiExpiresOn),
            hours: { create: hoursCreate }
          }
        }
      },
      include: { branches: true }
    });

    // Seed first menu items into a default "Specials" category if any were submitted
    if (data.menuItems.length > 0) {
      const branch = created.branches[0];
      const category = await tx.category.create({
        data: { branchId: branch.id, slug: `${branch.slug}-specials`, name: 'Specials', sortOrder: 0 }
      });
      let i = 0;
      for (const m of data.menuItems) {
        const itemSlug = `${category.slug}-${slugify(m.name)}-${++i}`;
        await tx.menuItem.create({
          data: {
            branchId: branch.id,
            categoryId: category.id,
            name: m.name,
            slug: itemSlug,
            description: m.description,
            price: m.price as any,
            isVeg: m.isVeg ?? true,
            imageUrl: pictures.url(m.imageUrl),
            isAvailable: true,
            sortOrder: i
          }
        });
      }
    }
    return created;
  }).catch(async (e) => {
    await pictures.undo();
    if ((e as { code?: string }).code === 'P2002') return null;
    throw e;
  });
  if (!restaurant) return new Response('That email or restaurant name was just taken. Please try again.', { status: 409 });

  return Response.json({ restaurantId: restaurant.id, status: restaurant.status, slug: restaurant.slug });
}
