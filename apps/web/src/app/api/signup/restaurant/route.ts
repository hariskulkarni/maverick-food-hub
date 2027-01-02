import { restaurantAddress } from '@/server/brands';
import { NextRequest } from 'next/server';
import { z } from 'zod';
import argon2 from 'argon2';
import { prisma } from '@/server/db';
import { Role, RestaurantStatus } from '@prisma/client';
import { canSendEmail } from '@/server/feature-flags';
import { signupBody } from '@/server/http/signup-guard';
import { rateLimit } from '@/server/http/rate-limit';
import { newConfirmToken, sendAddressTakenEmail, sendConfirmEmail } from '@/server/auth/email-confirmation';
import { findUserByEmail } from '@/server/user-lookup';
import { imageRef, parseOrJsonError } from '@/server/zod-helpers';
import { audit } from '@/server/audit';
import { clientIp } from '@/server/http/client-ip';
import { fssaiBlocker } from '@/server/food-license';
import { claimSignupUploads } from '@/server/signup-uploads';
import { saysNonVeg } from '@/lib/veg-mark';
import { validateFssai, validateIndianPhone, validateIndiaLatLng, validatePinCode } from '@/lib/onboarding/validators';
import { changed } from '@/server/changes';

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
  fssaiCheckedOn: z.string().optional(),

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
  const realDay = (v: string | undefined) => {
    const day = new Date(v ?? '');
    return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === v ? day : null;
  };
  // A wrong end date is an error, never "no end date".
  const checkedOn = d.fssaiExpiresOn ? null : realDay(d.fssaiCheckedOn);
  put(validateFssai(d.fssaiLicenseNumber) ? 'fssaiLicenseNumber' : 'fssaiExpiresOn', fssaiBlocker(d.fssaiLicenseNumber, realDay(d.fssaiExpiresOn), checkedOn));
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

  const passwordHash = await argon2.hash(data.ownerPassword); // before the lookup, so a known address is not answered faster

  // The same answer whether or not the address has an account; the mailbox owner is told
  // by email, and the form's last screen explains both cases. Never waited for.
  const received = (mail: () => Promise<void>) => {
    void rateLimit(req, { name: 'signup-mail', limit: 2, windowMs: 86_400_000, key: data.ownerEmail, ignoreIp: true })
      .then((rl) => (rl.ok ? mail() : undefined))
      .catch(() => {});
    return Response.json({ ok: true });
  };

  // Without an email provider nobody could tell a real owner that no application was made,
  // so until one is set up the form says it. Signups are rate limited either way.
  const taken = () => canSendEmail()
    ? received(() => sendAddressTakenEmail(data.ownerEmail))
    : new Response('This email already has an account, so no application was made. Please use another email address.', { status: 409 });

  // C8: this is a PUBLIC, unauthenticated route. If the email already belongs to
  // any user — including an existing ADMIN — nothing is made or changed. Previously an existing ADMIN
  // fell through to the update branch below and had their password hash replaced
  // by an unauthenticated caller (full account takeover). Adding a second
  // restaurant for an existing admin is an authenticated operation handled by the
  // platform wizard (src/app/api/platform/restaurants/wizard/route.ts), not here.
  if (await findUserByEmail(data.ownerEmail)) return taken();

  // Unique restaurant slug
  const baseSlug = restaurantAddress(data.restaurantName) || 'restaurant'; // a Hindi or Telugu name has no a-z letters
  let slug = baseSlug;
  let n = 0;
  while (await prisma.restaurant.findUnique({ where: { slug } })) { n++; slug = `${baseSlug}${n}`; }

  const branchSlug = `${slug}-${slugify(data.branchName)}`;

  // Build hours: convert closed days to openMin=closeMin=0, default to 11–23 if none supplied.
  const hoursCreate = (data.hours ?? Array.from({ length: 7 }).map((_, i) => ({ dayOfWeek: i, openMin: 11 * 60, closeMin: 23 * 60, closed: false }))).map((h) => ({
    dayOfWeek: h.dayOfWeek,
    openMin:   h.closed ? 0 : h.openMin,
    closeMin:  h.closed ? 0 : h.closeMin
  }));

  const pictures = await claimSignupUploads([data.logoUrl, data.coverImageUrl, ...data.menuItems.map((m) => m.imageUrl)], slug);

  // All or nothing: a half-made signup would leave an account whose email can
  // never sign up again. P2002 = the same email or slug was taken meanwhile.
  const confirm = newConfirmToken();
  const restaurant = await prisma.$transaction(async (tx) => {
    // The address has no account here (the guard above returns otherwise), so this
    // only ever creates a brand-new owner — never mutates an existing account.
    const owner = await tx.user.create({
      data: { email: data.ownerEmail, name: data.ownerName, passwordHash, role: Role.ADMIN, emailConfirmation: { create: confirm.data } }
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
            fssaiExpiresOn: data.fssaiExpiresOn ? new Date(data.fssaiExpiresOn) : null,
            fssaiCheckedOn: !data.fssaiExpiresOn && data.fssaiCheckedOn ? new Date(data.fssaiCheckedOn) : null,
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
            isVeg: m.isVeg ?? !saysNonVeg(m.name),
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
  if (!restaurant) {
    if (await findUserByEmail(data.ownerEmail)) return taken();
    return new Response('That restaurant name was just taken. Please try again.', { status: 409 });
  }

  changed('approvals');
  const [branch] = restaurant.branches;
  if (branch?.fssaiCheckedOn) {
    await audit('restaurant.settings.update', {
      actorId: restaurant.ownerUserId, actorRole: Role.ADMIN, restaurantId: restaurant.id, entityType: 'Branch', entityId: branch.id,
      after: { fssaiLicenseNumber: branch.fssaiLicenseNumber, fssaiExpiresOn: null, fssaiCheckedOn: branch.fssaiCheckedOn }, ipAddress: clientIp(req.headers),
    });
  }
  return received(() => sendConfirmEmail(data.ownerEmail, confirm.raw));
}
