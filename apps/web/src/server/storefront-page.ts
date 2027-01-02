/** What /admin/storefront and /admin/storefront/kitchen show, for the pages and for the staff app. */
import type { Restaurant } from '@prisma/client';
import { kitchenSettingsOf, type TicketSettings } from '@/lib/kitchen-settings';
import { renderKotHtml } from '@/lib/kot-ticket';
import { prisma } from './db';
import { PUBLIC_SITE } from './restaurant-settings';
import {
  HERO_FIT_LABELS, HERO_FITS, HERO_HEIGHT_HINTS, HERO_HEIGHT_LABELS, HERO_HEIGHTS, HERO_POSITION_LABELS, HERO_POSITIONS, HERO_WIDTH_HINTS, HERO_WIDTH_LABELS, HERO_WIDTHS,
  LOGO_FIT_LABELS, LOGO_FITS, LOGO_SHAPE_LABELS, LOGO_SHAPES, parseStorefrontConfig,
} from './storefront-cms';

type Page = Pick<Restaurant, 'id' | 'slug' | 'coverImageUrl' | 'storefrontConfig'>;

/** The saved design and the categories of every branch, in the order of the menu. */
export async function storefrontPage(r: Page) {
  const rows = await prisma.category.findMany({
    where: { branch: { restaurantId: r.id } },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    select: { id: true, name: true, sortOrder: true, isActive: true, _count: { select: { menuItems: true } } },
  });
  return {
    config: parseStorefrontConfig(r.storefrontConfig),
    categories: rows.map(({ _count, ...c }) => ({ ...c, itemCount: _count.menuItems })),
    slug: r.slug,
    coverImageUrl: r.coverImageUrl ?? null,
  };
}

const choices = <T extends string>(ids: readonly T[], labels: Record<T, string>, hints?: Record<T, string>) => ids.map((id) => ({ id, label: labels[id], ...(hints && { sub: hints[id] }) }));

export const storefrontForApp = async (r: Page & Pick<Restaurant, 'name' | 'logoUrl'>) => ({
  ...(await storefrontPage(r)),
  restaurantId: r.id,
  name: r.name,
  logoUrl: r.logoUrl,
  url: `${PUBLIC_SITE()}/r/${r.slug}`,
  kitchen: kitchenSettingsOf(r.storefrontConfig),
  choices: {
    width: choices(HERO_WIDTHS, HERO_WIDTH_LABELS, HERO_WIDTH_HINTS), height: choices(HERO_HEIGHTS, HERO_HEIGHT_LABELS, HERO_HEIGHT_HINTS),
    fit: choices(HERO_FITS, HERO_FIT_LABELS), position: choices(HERO_POSITIONS, HERO_POSITION_LABELS),
    logoFit: choices(LOGO_FITS, LOGO_FIT_LABELS), logoShape: choices(LOGO_SHAPES, LOGO_SHAPE_LABELS),
  },
});

/** A made-up order on the kitchen ticket, with the settings as they are on the screen and not saved yet. */
export function sampleTicketHtml(restaurantName: string, settings: TicketSettings): string {
  const now = Date.parse('2026-01-15T14:00:00Z');
  const biryani = { name: 'Chicken Biryani', quantity: 1, selectedVariantName: 'Full', modifiersSummary: 'Extra raita, No onion', notes: 'Nut allergy', category: { name: 'Mains', sortOrder: 2 } };
  return renderKotHtml({
    code: 'SAMPLE-1', status: 'ACCEPTED', placedAt: new Date(now - 4 * 60_000), scheduledFor: new Date(now + 30 * 60_000), restaurantName, branchName: 'Your branch', fulfillmentType: 'DINE_IN', tableName: '4',
    customerName: 'Customer name', customerPhone: 'Customer phone', payment: 'Paid online', customerNotes: 'Please pack the gravy separately.',
    items: [
      biryani, { name: 'Paneer Tikka', quantity: 2, category: { name: 'Starters', sortOrder: 1 } }, biryani,
      { name: 'Family Combo', quantity: 1, parts: [{ name: 'Butter Naan', quantity: 4 }, { name: 'Lassi', quantity: 2 }] },
    ],
  }, settings, { print: false });
}
