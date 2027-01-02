import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { cancelPendingPauses } from '@/server/branch-pause';
import { auth } from '@/server/auth';
import { audit } from '@/server/audit';
import { clientIp } from '@/server/http/client-ip';
import { istDayKey, istTodayKey } from '@/lib/ist';
import { tenantAdminOrError } from '@/server/tenancy';
import { parseOrJsonError } from '@/server/zod-helpers';
import { validateEmail, validateFssai, validateIndiaLatLng, validateIndianPhone, validatePinCode } from '@/lib/onboarding/validators';

const HoursDay = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  openMin:   z.number().int().min(0).max(24 * 60),
  closeMin:  z.number().int().min(0).max(24 * 60),
  closed:    z.boolean().optional()
});

// A date arriving from the form as 'YYYY-MM-DD' (or full ISO), '' or null.
// Empty/blank clears the field; a value is parsed to a Date. Invalid strings
// are rejected so we never silently store an "Invalid Date".
const NullableDate = z
  .union([z.string(), z.null()])
  .optional()
  .transform((v) => {
    if (v === undefined) return undefined; // absent → leave unchanged
    if (v === null || v === '') return null; // explicit clear
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? undefined : d; // garbage → ignore
  });

// Nullable trimmed string: '' or null clears; absent leaves unchanged.
const NullableText = (max: number) =>
  z
    .union([z.string().max(max), z.null()])
    .optional()
    .transform((v) => {
      if (v === undefined) return undefined; // absent → leave unchanged
      if (v === null) return null; // explicit clear
      return v.trim() === '' ? null : v.trim();
    });

const Required = (max: number) => z.string().trim().min(1, 'This cannot be empty.').max(max).optional();

const Body = z.object({
  name:             Required(80),
  phone:            NullableText(40),
  email:            NullableText(200),
  line1:            Required(200),
  city:             Required(80),
  state:            NullableText(80),
  postalCode:       z.string().trim().max(20).optional(),
  country:          z.string().max(8).optional(),
  latitude:         z.number().min(-90).max(90).nullable().optional(),
  longitude:        z.number().min(-180).max(180).nullable().optional(),
  serviceRadiusKm:  z.number().min(0).max(100).optional(),
  taxRatePct:       z.number().min(0).max(50).optional(),
  baseDeliveryFee:  z.number().min(0).max(5000).optional(),
  perKmDeliveryFee: z.number().min(0).max(500).optional(),
  packagingFee:     z.number().min(0).max(1000).optional(),
  isActive:         z.boolean().optional(),
  hours:            z.array(HoursDay).length(7).optional(),

  // ── FSSAI food-license fields (all optional / nullable) ────────────────
  fssaiLicenseNumber:   NullableText(40),
  fssaiLicenseHolder:   NullableText(160),
  fssaiLicenseType:     NullableText(40),
  fssaiLicenseAddress:  NullableText(400),
  fssaiIssuedOn:        NullableDate,
  fssaiRenewedOn:       NullableDate,
  fssaiExpiresOn:       NullableDate,
  fssaiCheckedOn:       NullableDate,
  // Accept either an absolute URL (S3/CDN) or a relative path like
  // "/uploads/food-licenses/x.jpg" (local-storage driver). z.string().url()
  // rejects relative paths, which 500'd the save whenever a licence photo was
  // uploaded in local-storage mode — so validate as a bounded string instead.
  fssaiLicenseImageUrl: z.union([z.string().max(2048), z.null()]).optional().transform((v) => (v === undefined ? undefined : v === null || v.trim() === '' ? null : v.trim())).refine((v) => !v || /^(\/|https?:\/\/)/i.test(v), 'Must be a URL or a path starting with /'),
  fssaiLicenseNotes:    NullableText(500)
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const { id } = await params;
  const branch = await prisma.branch.findFirst({ where: { id, restaurantId: restaurant.id } });
  if (!branch) return new Response('Not found', { status: 404 });

  const parsed = parseOrJsonError(Body, await req.json().catch(() => null));
  if (parsed instanceof Response) return parsed;
  const data = parsed;
  const { hours, ...rest } = data;

  const refuse = (bad: string) => Response.json({ error: bad, message: bad }, { status: 400 });
  // Each is checked only when it changes, so an older branch with a bad value can still save other fields.
  const changed = <K extends keyof typeof rest & keyof typeof branch>(k: K) => rest[k] !== undefined && (rest[k] as unknown) !== branch[k];
  const lat = rest.latitude === undefined ? branch.latitude : rest.latitude;
  const lng = rest.longitude === undefined ? branch.longitude : rest.longitude;
  const day = (d: Date | null | undefined) => d?.getTime();
  const issued = rest.fssaiIssuedOn === undefined ? branch.fssaiIssuedOn : rest.fssaiIssuedOn;
  const expires = rest.fssaiExpiresOn === undefined ? branch.fssaiExpiresOn : rest.fssaiExpiresOn;
  const licenceDatesChanged = day(issued) !== day(branch.fssaiIssuedOn) || day(expires) !== day(branch.fssaiExpiresOn);
  const wrong =
    (changed('postalCode') && validatePinCode(rest.postalCode)) ||
    (changed('phone') && validateIndianPhone(rest.phone)) ||
    (changed('email') && validateEmail(rest.email)) ||
    ((changed('latitude') || changed('longitude')) &&
      (lat == null || lng == null ? 'The map pin cannot be empty: without it there is no delivery. Move the pin instead.' : validateIndiaLatLng(lat, lng))) ||
    (licenceDatesChanged && issued && expires && issued > expires && 'The FSSAI issue date cannot be after the expiry date.') ||
    (hours?.some((h) => !h.closed && h.openMin === h.closeMin) && 'Opening and closing time cannot be the same. Switch the day off if you are closed.');
  if (wrong) return refuse(wrong);

  if (rest.fssaiLicenseNumber) rest.fssaiLicenseNumber = rest.fssaiLicenseNumber.replace(/\s+/g, '');
  if (rest.fssaiLicenseNumber !== undefined && rest.fssaiLicenseNumber !== branch.fssaiLicenseNumber) {
    const bad = validateFssai(rest.fssaiLicenseNumber);
    if (bad) return refuse(bad);
    // The old check was for the old number.
    if (rest.fssaiCheckedOn === undefined) rest.fssaiCheckedOn = null;
  }
  // The check only counts without an end date.
  if (expires && (rest.fssaiCheckedOn || branch.fssaiCheckedOn)) rest.fssaiCheckedOn = null;
  const checked = rest.fssaiCheckedOn === undefined ? branch.fssaiCheckedOn : rest.fssaiCheckedOn;
  if (!expires && checked && day(checked) !== day(branch.fssaiCheckedOn) && istDayKey(checked) > istTodayKey()) return refuse('The FoSCoS check date cannot be in the future');
  if (!expires && !checked && (branch.fssaiExpiresOn || branch.fssaiCheckedOn)) {
    return refuse('Enter the date your FSSAI licence is valid until, or the day you saw it as active on FoSCoS.');
  }

  await prisma.$transaction(async (tx) => {
    // Only a real change: saving other fields during a timed pause must not turn it into "switched off".
    if (rest.isActive !== undefined && rest.isActive !== branch.isActive) await cancelPendingPauses(tx, id);
    await tx.branch.update({
      where: { id },
      data: {
        ...rest,
        baseDeliveryFee:  rest.baseDeliveryFee  != null ? (rest.baseDeliveryFee  as any) : undefined,
        perKmDeliveryFee: rest.perKmDeliveryFee != null ? (rest.perKmDeliveryFee as any) : undefined,
        packagingFee:     rest.packagingFee     != null ? (rest.packagingFee     as any) : undefined
      }
    });

    if (hours) {
      // Replace all 7 days atomically. A "closed" day is stored as openMin == closeMin == 0.
      await tx.operatingHours.deleteMany({ where: { branchId: id } });
      await tx.operatingHours.createMany({
        data: hours.map((h) => ({
          branchId:  id,
          dayOfWeek: h.dayOfWeek,
          openMin:   h.closed ? 0 : h.openMin,
          closeMin:  h.closed ? 0 : h.closeMin
        }))
      });
    }
  });

  const licence = (b: { fssaiLicenseNumber: string | null; fssaiExpiresOn: Date | null; fssaiCheckedOn: Date | null }) =>
    ({ fssaiLicenseNumber: b.fssaiLicenseNumber, fssaiExpiresOn: b.fssaiExpiresOn, fssaiCheckedOn: b.fssaiCheckedOn });
  const before = licence(branch);
  const after = licence({ fssaiLicenseNumber: rest.fssaiLicenseNumber === undefined ? branch.fssaiLicenseNumber : rest.fssaiLicenseNumber, fssaiExpiresOn: expires, fssaiCheckedOn: checked });
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    const session = await auth();
    await audit('restaurant.settings.update', {
      actorId: session?.user?.id, actorRole: session?.user?.role, restaurantId: restaurant.id,
      entityType: 'Branch', entityId: id, before, after, ipAddress: clientIp(req.headers),
    });
  }

  const updated = await prisma.branch.findUnique({ where: { id }, include: { hours: { orderBy: { dayOfWeek: 'asc' } } } });
  return Response.json(updated);
}
