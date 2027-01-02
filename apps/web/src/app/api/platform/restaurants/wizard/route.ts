/**
 * Super-admin "create restaurant" wizard — single transactional endpoint.
 *
 * The wizard collects every piece of state the platform needs to spin up a new
 * tenant in one shot (identity, brand assignment, first branch, staff
 * accounts, optional starter riders, optional seeded starter menu). We commit
 * it all inside one `prisma.$transaction` so a partially-broken restaurant is
 * never left behind on validation/uniqueness errors.
 *
 * Returns the freshly-created Restaurant id + slug + the temp credentials for
 * the new admin and kitchen users so the wizard can present them to the
 * super-admin (who will hand them off to the restaurant onboard contact).
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import argon2 from 'argon2';
import { Prisma, Role } from '@prisma/client';
import { fssaiBlocker } from '@/server/food-license';
import { prisma } from '@/server/db';
import { findUserByEmail, findUserByPhone } from '@/server/user-lookup';
import { DEFAULT_COMMISSION_PCT, MAX_COMMISSION_PCT } from '@/lib/platform-fees';
import { toIndianMobileE164 } from '@/server/phone';
import { auth } from '@/server/auth';
import { audit } from '@/server/audit';
import { log } from '@/server/log';
import { slugifyName } from '@/server/brands';
import {
  RESERVED_RESTAURANT_SLUGS,
  normaliseRestaurantSlug,
  isValidLatLng
} from '@/server/restaurant-wizard';
import { imageRef } from '@/server/zod-helpers';
import { revalidateRestaurantSurfaces } from '@/server/revalidate';
import { clientIp } from '@/server/http/client-ip';

// ── Zod schema ──────────────────────────────────────────────────────────────

const NonEmptyString = z.string().min(1).max(200);
const OptionalString = z.string().max(500).optional().nullable().or(z.literal('').transform(() => null));
const OptionalEmail = z.string().email().optional().nullable().or(z.literal('').transform(() => null));

const IdentitySchema = z.object({
  name:           NonEmptyString,
  slug:           z.string().max(80).optional().nullable(),
  cuisine:        OptionalString,
  tagline:        OptionalString,
  description:    OptionalString,
  logoUrl:        imageRef.optional().nullable(),
  coverImageUrl:  imageRef.optional().nullable(),
  contactEmail:   OptionalEmail,
  contactPhone:   OptionalString,
  commissionPct:  z.number().min(0).max(MAX_COMMISSION_PCT).default(DEFAULT_COMMISSION_PCT)
});

const BrandSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('solo') }),
  z.object({ mode: z.literal('existing'), brandId: NonEmptyString }),
  z.object({
    mode: z.literal('new'),
    name: NonEmptyString,
    slug: z.string().max(80).optional().nullable(),
    tagline: OptionalString
  })
]);

const BranchSchema = z.object({
  name:             NonEmptyString,
  line1:            NonEmptyString,
  city:             NonEmptyString,
  state:            OptionalString,
  postalCode:       NonEmptyString,
  country:          z.string().default('IN'),
  latitude:         z.number().nullable(),
  longitude:        z.number().nullable(),
  serviceRadiusKm:  z.number().min(0.5).max(50).default(7),
  taxRatePct:       z.number().min(0).max(40).default(5),
  baseDeliveryFee:  z.number().min(0).max(2000).default(40),
  perKmDeliveryFee: z.number().min(0).max(200).default(8),
  packagingFee:     z.number().min(0).max(1000).default(20),
  // The wizard creates a live restaurant, so a valid licence is compulsory.
  fssaiLicenseNumber: z.string().transform((v) => v.replace(/\s+/g, '')),
  fssaiExpiresOn: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'FSSAI expiry date is required')]),
  // Only for a licence without an end date: the day it was seen as active on FoSCoS.
  fssaiCheckedOn: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a date')]).optional(),
  // 7 rows (0 = Sunday). A closed day is openMin = closeMin = 0. Omitted ⇒ no
  // rows (legacy "always open"), which the readiness check flags.
  hours: z.array(z.object({
    dayOfWeek: z.number().int().min(0).max(6),
    openMin: z.number().int().min(0).max(1440),
    closeMin: z.number().int().min(0).max(1440)
  })).length(7).optional()
}).superRefine((v, ctx) => {
  const why = fssaiBlocker(v.fssaiLicenseNumber, v.fssaiExpiresOn, v.fssaiCheckedOn);
  if (why) ctx.addIssue({ code: 'custom', path: ['fssaiLicenseNumber'], message: why });
});

const StaffSchema = z.object({
  role: z.enum(['ADMIN', 'KITCHEN']),
  email: z.string().email(),
  // tempPassword is generated client-side so the user sees the same value the
  // wizard shows them. We still re-validate length to stop dud submits.
  tempPassword: z.string().min(8).max(64),
  name: OptionalString
});

const RiderSchema = z.object({
  phone: z.string().max(20).transform((v, ctx) => {
    const phone = toIndianMobileE164(v);
    if (!phone) ctx.addIssue({ code: 'custom', message: 'Enter a 10-digit Indian mobile number' });
    return phone ?? '';
  }),
  name: OptionalString,
  vehicleType: z.enum(['BIKE', 'SCOOTER', 'BICYCLE']).default('BIKE'),
  vehicleNumber: OptionalString
});

// Dine-in reservations config (optional). When `enabled` is false everything
// else is ignored and the restaurant is created with dineInEnabled = false.
const DineInTableSchema = z.object({
  name: z.string().min(1).max(60),
  capacity: z.number().int().min(1).max(50)
});
const DineInSchema = z.object({
  enabled: z.boolean().default(false),
  deposit: z.number().min(0).max(100000).default(200),
  discountPct: z.number().int().min(0).max(100).default(10),
  durationMin: z.number().int().min(15).max(600).default(90),
  tables: z.array(DineInTableSchema).max(200).default([])
}).default({ enabled: false, deposit: 200, discountPct: 10, durationMin: 90, tables: [] });

const Body = z.object({
  identity: IdentitySchema,
  brand: BrandSchema,
  branch: BranchSchema,
  staff: z.array(StaffSchema).min(2),
  riders: z.array(RiderSchema).default([]),
  seedStarterMenu: z.boolean().default(true),
  dineIn: DineInSchema,
  allowFreebies: z.boolean().default(false)
});

type ParsedBody = z.infer<typeof Body>;

// ── Helpers ────────────────────────────────────────────────────────────────

async function uniqueRestaurantSlug(base: string): Promise<string> {
  let slug = base;
  let n = 2;
  while (n < 1000) {
    const hit = await prisma.restaurant.findUnique({ where: { slug } });
    if (!hit) return slug;
    slug = `${base}${n++}`;
  }
  throw new Error('Could not find a free slug');
}

async function uniqueBranchSlug(base: string): Promise<string> {
  let slug = base;
  let n = 2;
  while (n < 1000) {
    const hit = await prisma.branch.findUnique({ where: { slug } });
    if (!hit) return slug;
    slug = `${base}-${n++}`;
  }
  throw new Error('Could not find a free branch slug');
}

async function uniqueBrandSlug(base: string): Promise<string> {
  let slug = base;
  let n = 2;
  while (n < 1000) {
    const hit = await (prisma as any).brand.findUnique({ where: { slug } });
    if (!hit) return slug;
    slug = `${base}-${n++}`;
  }
  throw new Error('Could not find a free brand slug');
}

function isJsonError(status: number, code: string, message: string, extra?: Record<string, unknown>) {
  return Response.json({ error: code, message, ...(extra ?? {}) }, { status });
}

// ── POST ────────────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  // Auth guard. We check inline (rather than the throwing requireSuperAdmin
  // helper) so an unauthenticated / non-super / superseded session yields a
  // clean 401/403 the client can act on — a thrown Response surfaces to the
  // browser as a confusing HTTP 500.
  const session = await auth();
  if (!session?.user) {
    return isJsonError(
      401,
      'UNAUTHENTICATED',
      'Your session has expired or you signed in on another device/tab (a newer login signs the previous one out). Please sign in again with the super-admin account and retry — your wizard entries are saved.'
    );
  }
  if (session.user.role !== Role.SUPER_ADMIN) {
    return isJsonError(
      403,
      'FORBIDDEN',
      'Only a super-admin can launch a restaurant. Your current session is not a super-admin account.'
    );
  }
  const actorId = session.user.id;

  let body: ParsedBody;
  try {
    body = Body.parse(await req.json());
  } catch (e) {
    if (e instanceof z.ZodError) {
      return isJsonError(400, 'INVALID_BODY', 'Validation failed', { issues: e.flatten() });
    }
    return isJsonError(400, 'INVALID_BODY', (e as Error).message);
  }

  // Restaurant slug — reject reserved values up front so the super-admin sees
  // a clean error instead of a P2002 collision later.
  const restSlugBase = normaliseRestaurantSlug(body.identity.slug ?? null, body.identity.name);
  if (!restSlugBase) {
    return isJsonError(400, 'INVALID_SLUG', 'Slug is reserved or otherwise invalid.');
  }

  // Lat / lng range guard.
  const { latitude, longitude } = body.branch;
  if (latitude == null || longitude == null || !isValidLatLng(latitude, longitude)) {
    return isJsonError(400, 'INVALID_COORDS', 'Set the map position of the kitchen. Without it, no customer is in reach.');
  }

  // Email uniqueness for every staff row — we want a clean 409 instead of a
  // partway-through transaction abort.
  const staffEmails = body.staff.map((s) => s.email.toLowerCase().trim());
  if (new Set(staffEmails).size !== staffEmails.length) {
    return isJsonError(400, 'DUPLICATE_EMAIL', 'Each staff email must be unique within the wizard.');
  }
  const existingByEmail = (await Promise.all(staffEmails.map((e) => findUserByEmail(e)))).filter((u) => u !== null);
  if (existingByEmail.length > 0) {
    return isJsonError(409, 'EMAIL_TAKEN', 'One or more staff emails are already registered.', {
      emails: existingByEmail.map((u) => u.email)
    });
  }

  // Rider phone uniqueness ─ same defensive check.
  const riderPhones = body.riders.map((r) => r.phone);
  if (new Set(riderPhones).size !== riderPhones.length) {
    return isJsonError(400, 'DUPLICATE_PHONE', 'Rider phone numbers must be unique within the wizard.');
  }
  if (riderPhones.length > 0) {
    const existingPhones = (await Promise.all(riderPhones.map((p) => findUserByPhone(p)))).filter((u) => u !== null);
    if (existingPhones.length > 0) {
      return isJsonError(409, 'PHONE_TAKEN', 'One or more rider phone numbers are already registered.', {
        phones: existingPhones.map((u) => u.phone)
      });
    }
  }

  // Exactly one admin row required, plus at least one kitchen row.
  const adminRow = body.staff.find((s) => s.role === 'ADMIN');
  const kitchenRows = body.staff.filter((s) => s.role === 'KITCHEN');
  if (!adminRow || kitchenRows.length === 0) {
    return isJsonError(400, 'STAFF_INCOMPLETE', 'Need one ADMIN and at least one KITCHEN user.');
  }

  // Hash all staff passwords up front (argon2 is async but cheap).
  const staffWithHashes = await Promise.all(body.staff.map(async (s) => ({
    ...s,
    email: s.email.toLowerCase().trim(),
    hash: await argon2.hash(s.tempPassword)
  })));
  const adminHashed = staffWithHashes.find((s) => s.role === 'ADMIN')!;
  const kitchenHashed = staffWithHashes.filter((s) => s.role === 'KITCHEN');

  // If we're creating a brand-new Brand, derive its slug now so it's part of
  // the transaction.
  let preparedBrandSlug: string | null = null;
  if (body.brand.mode === 'new') {
    const base = slugifyName(body.brand.slug ?? body.brand.name);
    if (!base) return isJsonError(400, 'INVALID_BRAND_SLUG', 'Brand slug is invalid.');
    preparedBrandSlug = await uniqueBrandSlug(base);
  }

  // Duplicate-creation guard (Bug #2).
  //
  // The /platform/restaurants/new wizard creates a Restaurant + owner User +
  // brand membership + branch + menu in a single transaction. There is NO
  // "edit existing restaurant" mode in this wizard — yet users have been
  // reaching it from contexts where they meant to edit, ending up with two
  // outlets named the same thing (e.g. two "Wrap n Roll"). The 60-second
  // window we used previously didn't help when the wizard was re-run hours
  // or days apart.
  //
  // Defensive policy: if ANY existing restaurant has the same (name,
  // ownerEmail) regardless of how long ago it was created — assume the user
  // means to EDIT, not CREATE. Return 409 with the existing restaurant's id
  // so the client can route them to /platform/restaurants/<id> instead.
  // Legitimate franchise reuse (same owner, two outlets with same name) is
  // rare; admins can vary the name slightly ("Wrap n Roll · Banjara Hills")
  // to bypass.
  const dupeName = body.identity.name.trim();
  const dupeOwnerEmail = body.staff?.find((s: any) => s.role === 'ADMIN')?.email?.toLowerCase().trim();
  if (dupeOwnerEmail) {
    const existing = await prisma.restaurant.findFirst({
      where: {
        name: dupeName,
        owner: { email: dupeOwnerEmail },
        status: { not: 'REJECTED' as any },
      },
      select: { id: true, slug: true, name: true, createdAt: true, status: true },
      orderBy: { createdAt: 'asc' },
    });
    if (existing) {
      return isJsonError(
        409,
        'DUPLICATE_RESTAURANT',
        `A restaurant named "${existing.name}" owned by ${dupeOwnerEmail} already exists (created ${existing.createdAt.toISOString()}). To EDIT it, search for it on the Restaurants page. To create a different outlet under the same name, append a distinguisher (e.g. "${existing.name} · Banjara Hills").`,
        { existingRestaurantId: existing.id, existingSlug: existing.slug },
      );
    }
  }

  const restaurantSlug = await uniqueRestaurantSlug(restSlugBase);
  const branchSlug = await uniqueBranchSlug(slugifyName(`${restaurantSlug}-${body.branch.name}`) || `${restaurantSlug}-main`);

  let result: {
    restaurantId: string;
    slug: string;
    brandId: string | null;
    adminCredentials: { email: string; tempPassword: string };
    kitchenCredentials: { email: string; tempPassword: string }[];
    riderCount: number;
  };

  try {
    result = await prisma.$transaction(async (tx) => {
      // 1. Brand (if new)
      let brandId: string | null = null;
      if (body.brand.mode === 'existing') {
        const found = await (tx as any).brand.findUnique({ where: { id: body.brand.brandId } });
        if (!found) throw new Error('BRAND_NOT_FOUND');
        brandId = found.id;
      } else if (body.brand.mode === 'new') {
        const created = await (tx as any).brand.create({
          data: {
            name: body.brand.name,
            slug: preparedBrandSlug!,
            tagline: body.brand.tagline ?? null
          }
        });
        brandId = created.id;
      }

      // 2. Owner ADMIN user
      const ownerUser = await tx.user.create({
        data: {
          email: adminHashed.email,
          name: adminHashed.name ?? null,
          passwordHash: adminHashed.hash,
          mustChangePassword: true, // set by the super admin — owner picks their own at first login
          role: Role.ADMIN
        }
      });

      // 3. Restaurant
      const restaurant = await tx.restaurant.create({
        data: {
          slug: restaurantSlug,
          name: body.identity.name,
          tagline: body.identity.tagline ?? null,
          description: body.identity.description ?? null,
          cuisine: body.identity.cuisine ?? null,
          logoUrl: body.identity.logoUrl ?? null,
          coverImageUrl: body.identity.coverImageUrl ?? null,
          contactEmail: body.identity.contactEmail ?? null,
          contactPhone: body.identity.contactPhone ?? null,
          commissionPct: body.identity.commissionPct,
          status: 'PENDING', // approved, but customers see it only after Go live
          approvedAt: new Date(),
          ownerUserId: ownerUser.id,
          brandId,
          // Dine-in reservations config (snapshotted onto the restaurant). When
          // the toggle is off these defaults are harmless since dineInEnabled
          // gates the whole feature.
          dineInEnabled: body.dineIn.enabled,
          allowFreebies: body.allowFreebies,
          ...(body.dineIn.enabled
            ? {
                reservationDeposit: new Prisma.Decimal(body.dineIn.deposit),
                reservationDiscountPct: body.dineIn.discountPct,
                reservationDurationMin: body.dineIn.durationMin
              }
            : {})
        }
      });

      // 4. RestaurantUser membership for owner
      await tx.restaurantUser.create({
        data: { restaurantId: restaurant.id, userId: ownerUser.id, role: Role.ADMIN }
      });

      // 5. First branch
      const branch = await tx.branch.create({
        data: {
          restaurantId: restaurant.id,
          name: body.branch.name,
          slug: branchSlug,
          line1: body.branch.line1,
          city: body.branch.city,
          state: body.branch.state ?? null,
          postalCode: body.branch.postalCode,
          country: body.branch.country ?? 'IN',
          latitude,
          longitude,
          serviceRadiusKm: body.branch.serviceRadiusKm,
          taxRatePct: body.branch.taxRatePct,
          baseDeliveryFee: new Prisma.Decimal(body.branch.baseDeliveryFee),
          perKmDeliveryFee: new Prisma.Decimal(body.branch.perKmDeliveryFee),
          packagingFee: new Prisma.Decimal(body.branch.packagingFee),
          fssaiLicenseNumber: body.branch.fssaiLicenseNumber,
          fssaiExpiresOn: body.branch.fssaiExpiresOn ? new Date(body.branch.fssaiExpiresOn) : null,
          fssaiCheckedOn: !body.branch.fssaiExpiresOn && body.branch.fssaiCheckedOn ? new Date(body.branch.fssaiCheckedOn) : null,
          ...(body.branch.hours ? { hours: { create: body.branch.hours } } : {})
        }
      });

      // 5b. Initial dine-in tables (only when reservations are enabled).
      if (body.dineIn.enabled && body.dineIn.tables.length > 0) {
        await tx.restaurantTable.createMany({
          data: body.dineIn.tables.map((t, i) => ({
            branchId: branch.id,
            name: t.name.trim(),
            capacity: t.capacity,
            sortOrder: i
          }))
        });
      }

      // 6. Additional staff (kitchen) + BranchUser
      for (const k of kitchenHashed) {
        const u = await tx.user.create({
          data: {
            email: k.email,
            name: k.name ?? null,
            passwordHash: k.hash,
            mustChangePassword: true,
            role: Role.KITCHEN
          }
        });
        await tx.restaurantUser.create({
          data: { restaurantId: restaurant.id, userId: u.id, role: Role.KITCHEN }
        });
        await tx.branchUser.create({
          data: { branchId: branch.id, userId: u.id, role: Role.KITCHEN }
        });
      }

      // 7. Optional starter riders.
      for (const r of body.riders) {
        const phone = r.phone;
        const u = await tx.user.create({
          data: {
            phone,
            name: r.name ?? null,
            role: Role.RIDER
          }
        });
        await tx.riderProfile.create({
          data: {
            userId: u.id,
            branchId: branch.id,
            vehicleType: r.vehicleType,
            vehicleNumber: r.vehicleNumber ?? null
            // approvedAt left NULL — KYC still required before the rider can
            // claim live orders.
          }
        });
      }

      // 8. Seed starter menu (one Category + three placeholder items) so the
      // customer-facing page doesn't render empty before the admin logs in.
      if (body.seedStarterMenu) {
        const category = await tx.category.create({
          data: {
            branchId: branch.id,
            name: 'Starter menu',
            slug: 'starter-menu',
            sortOrder: 0
          }
        });
        const placeholders = [
          { name: 'Signature Dish',  price: 199, slug: 'signature-dish' },
          { name: 'House Special',   price: 249, slug: 'house-special' },
          { name: "Chef's Pick",     price: 299, slug: 'chefs-pick' }
        ];
        for (let i = 0; i < placeholders.length; i++) {
          const p = placeholders[i]!;
          await tx.menuItem.create({
            data: {
              branchId: branch.id,
              categoryId: category.id,
              name: p.name,
              slug: p.slug,
              price: new Prisma.Decimal(p.price),
              sortOrder: i,
              isAvailable: false // hidden until the admin reviews them
            }
          });
        }
      }

      return {
        restaurantId: restaurant.id,
        slug: restaurant.slug,
        brandId,
        adminCredentials: { email: adminHashed.email, tempPassword: adminRow.tempPassword },
        kitchenCredentials: kitchenHashed.map((k, i) => ({
          email: k.email,
          tempPassword: kitchenRows[i]!.tempPassword
        })),
        riderCount: body.riders.length
      };
    });
  } catch (e: any) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      // Slug / email / phone race we didn't catch above.
      return isJsonError(409, 'UNIQUE_VIOLATION', 'A field with this value already exists.', {
        target: (e.meta as any)?.target ?? null
      });
    }
    if ((e as Error).message === 'BRAND_NOT_FOUND') {
      return isJsonError(404, 'BRAND_NOT_FOUND', 'The selected brand no longer exists.');
    }
    log.error({ err: e }, 'restaurant wizard transaction failed');
    return isJsonError(500, 'WIZARD_FAILED', 'The restaurant could not be created. Nothing was saved.');
  }

  await audit('restaurant.wizard.create', {
    actorId,
    actorRole: session?.user?.role,
    restaurantId: result.restaurantId,
    entityId: result.restaurantId,
    after: {
      restaurantId: result.restaurantId,
      slug: result.slug,
      brandId: result.brandId,
      adminEmail: result.adminCredentials.email,
      kitchenEmails: result.kitchenCredentials.map((k) => k.email),
      riderCount: result.riderCount,
      fssaiLicenseNumber: body.branch.fssaiLicenseNumber,
      fssaiExpiresOn: body.branch.fssaiExpiresOn || null,
      fssaiCheckedOn: (!body.branch.fssaiExpiresOn && body.branch.fssaiCheckedOn) || null,
      seededStarterMenu: body.seedStarterMenu,
      dineInEnabled: body.dineIn.enabled,
      dineInTableCount: body.dineIn.enabled ? body.dineIn.tables.length : 0,
      allowFreebies: body.allowFreebies
    },
    ipAddress: clientIp(req.headers),
    userAgent: req.headers.get('user-agent')
  }).catch((err) => log.error({ err }, 'audit log restaurant.wizard.create failed'));

  // Auto-mint a default RESTAURANT-scope QR so the new tenant immediately shows
  // up on /platform/qr without a manual step. Failure is non-fatal — the page
  // will surface it as "missing" and a single "Generate" click fixes it.
  try {
    const { ensureRestaurantQr } = await import('@/server/qr');
    await ensureRestaurantQr(result.restaurantId);
  } catch (err) {
    log.error({ err, restaurantId: result.restaurantId }, 'auto-mint restaurant QR failed');
  }

  revalidateRestaurantSurfaces(result.slug);
  return Response.json(result, { status: 201 });
}
