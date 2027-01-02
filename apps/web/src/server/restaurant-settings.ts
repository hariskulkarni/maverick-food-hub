/** What the settings, team and branch pages show, for the Flavrly Admin app and (team) the website. */
import type { Restaurant } from '@prisma/client';
import { prisma } from './db';
import { branchesWithoutDelivery } from './admin-dashboard';
import { licenseStatus, licenseStatusLabel } from './food-license';
import { REVENUE_ORDER } from './reports/revenue';
import {
  HERO_FITS, HERO_FIT_LABELS, HERO_HEIGHTS, HERO_HEIGHT_HINTS, HERO_HEIGHT_LABELS, HERO_POSITIONS, HERO_POSITION_LABELS, HERO_WIDTHS, HERO_WIDTH_HINTS, HERO_WIDTH_LABELS,
  LOGO_FITS, LOGO_FIT_LABELS, LOGO_SHAPES, LOGO_SHAPE_LABELS, parseStorefrontConfig,
} from './storefront-cms';

export const PUBLIC_SITE = () => (process.env.NEXT_PUBLIC_SITE_URL || 'https://flavrly.in').replace(/\/+$/, '');

const choices = <T extends string>(ids: readonly T[], labels: Record<T, string>, hints?: Record<T, string>) => ids.map((id) => ({ id, label: labels[id], ...(hints ? { sub: hints[id] } : {}) }));
const dayOf = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

/** No PAN, GSTIN, bank digits or commission: the settings page does not send them either. */
export async function restaurantSettings(r: Restaurant) {
  const [branches, noDelivery] = await Promise.all([
    prisma.branch.findMany({
      where: { restaurantId: r.id },
      orderBy: { createdAt: 'asc' },
      include: { hours: { orderBy: { dayOfWeek: 'asc' } }, _count: { select: { menuItems: true, orders: { where: REVENUE_ORDER }, riders: true } } },
    }),
    branchesWithoutDelivery(r.id),
  ]);
  return {
    site: PUBLIC_SITE(),
    restaurant: {
      slug: r.slug, name: r.name, tagline: r.tagline, description: r.description, cuisine: r.cuisine,
      contactEmail: r.contactEmail, contactPhone: r.contactPhone, logoUrl: r.logoUrl, coverImageUrl: r.coverImageUrl,
    },
    storefront: parseStorefrontConfig(r.storefrontConfig),
    choices: {
      heroWidth: choices(HERO_WIDTHS, HERO_WIDTH_LABELS, HERO_WIDTH_HINTS), heroHeight: choices(HERO_HEIGHTS, HERO_HEIGHT_LABELS, HERO_HEIGHT_HINTS),
      heroFit: choices(HERO_FITS, HERO_FIT_LABELS), heroPosition: choices(HERO_POSITIONS, HERO_POSITION_LABELS),
      logoFit: choices(LOGO_FITS, LOGO_FIT_LABELS), logoShape: choices(LOGO_SHAPES, LOGO_SHAPE_LABELS),
    },
    orderFlow: {
      autoAcceptOrders: r.autoAcceptOrders, scheduledOrdersEnabled: r.scheduledOrdersEnabled, selfPickupEnabled: r.selfPickupEnabled, dineInEnabled: r.dineInEnabled,
      reservationDeposit: Number(r.reservationDeposit), reservationDiscountPct: r.reservationDiscountPct, reservationDurationMin: r.reservationDurationMin, allowFreebies: r.allowFreebies,
    },
    branches: branches.map((b) => {
      const licence = licenseStatus(b.fssaiExpiresOn, !!b.fssaiLicenseNumber, b.fssaiCheckedOn);
      return {
        id: b.id, name: b.name, isActive: b.isActive, phone: b.phone, line1: b.line1, city: b.city, state: b.state, postalCode: b.postalCode, country: b.country,
        latitude: b.latitude, longitude: b.longitude, noDelivery: noDelivery.some((x) => x.id === b.id),
        serviceRadiusKm: b.serviceRadiusKm, taxRatePct: b.taxRatePct, baseDeliveryFee: Number(b.baseDeliveryFee), perKmDeliveryFee: Number(b.perKmDeliveryFee), packagingFee: Number(b.packagingFee),
        hours: b.hours.map(({ dayOfWeek, openMin, closeMin }) => ({ dayOfWeek, openMin, closeMin })),
        fssaiLicenseNumber: b.fssaiLicenseNumber, fssaiLicenseType: b.fssaiLicenseType, fssaiLicenseHolder: b.fssaiLicenseHolder, fssaiLicenseAddress: b.fssaiLicenseAddress,
        fssaiIssuedOn: dayOf(b.fssaiIssuedOn), fssaiRenewedOn: dayOf(b.fssaiRenewedOn), fssaiExpiresOn: dayOf(b.fssaiExpiresOn), fssaiCheckedOn: dayOf(b.fssaiCheckedOn),
        fssaiLicenseImageUrl: b.fssaiLicenseImageUrl, fssaiLicenseNotes: b.fssaiLicenseNotes,
        licence: { state: licence.state, label: licenseStatusLabel(licence), needsAttention: licence.needsAttention },
        counts: { menuItems: b._count.menuItems, orders: b._count.orders, riders: b._count.riders },
      };
    }),
  };
}

/** Everyone who can sign in to the restaurant. */
export async function restaurantTeam(r: Pick<Restaurant, 'id' | 'ownerUserId'>) {
  const [branches, members] = await Promise.all([
    prisma.branch.findMany({ where: { restaurantId: r.id }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true, isActive: true } }),
    prisma.restaurantUser.findMany({
      where: { restaurantId: r.id },
      orderBy: { createdAt: 'asc' },
      select: { role: true, user: { select: { id: true, name: true, email: true, suspendedAt: true } } },
    }),
  ]);
  return { branches, staff: members.map(({ user: { suspendedAt, ...user }, ...m }) => ({ ...user, suspended: !!suspendedAt, role: m.role, isOwner: user.id === r.ownerUserId })) };
}
