/**
 * Shared data loader for the marketing homepage (`/r/[slug]`) and the ordering
 * page (`/r/[slug]/menu`). Both routes hit the same underlying restaurant +
 * branch + menu state, so we centralise the prisma calls here to avoid the
 * (expensive + drift-prone) duplication that would happen if each page did
 * its own loads.
 *
 * Returns one fat object containing everything either page might want to
 * render — pages cherry-pick the fields they need. Uses `notFound()` from
 * next/navigation for the bad-restaurant / no-branch case so both pages
 * inherit the same 404 behaviour.
 */
import { publishedRatingWhere } from '@/server/reviews/published';
import { notFound, redirect } from 'next/navigation';
import { auth } from '@/server/auth';
import { userCanAccessRestaurant } from '@/server/tenancy';
import { waitingToGoLive } from '@/lib/onboarding/approval';
import { prisma } from '@/server/db';
import { FOOD_FALLBACK } from '@/lib/food-images';
import {
  parseStorefrontConfig,
  themeStyleVars,
  type StorefrontConfig
} from '@/server/storefront-cms';
import {
  loadRulesForRestaurant,
  minutesUntilHappyHourEnds
} from '@/server/happy-hours';
import {
  isCategoryAvailableNow,
  isComboOrderable,
  servedAtTime,
  formatNextOpenLabel
} from '@/server/category-availability';
import { isBranchOpenAt, type BranchOpenStatus } from '@/server/operating-hours';
import type { CategoryFabEntry } from './category-fab';
import { cleanRow } from '@/lib/clean-text';
import { publicFssai } from '@/lib/public-fssai';
import { fssaiBlocker } from '@/server/food-license';
import { branchOrdering, STAFF_BRANCH_ORDER } from '@/server/branch-pause';
import { branchChoices, customerBranches, type BranchOption } from '@/server/customer-branch';
import { REVENUE_STATUS_FILTER } from '@/server/reports/revenue';

// Inline result type — readable enough; callers destructure what they need.
export interface RestaurantPageData {
  // Loaded prisma rows (kept as any because the Prisma client is intentionally
  // stale around the newer brand/dineIn/fssai columns elsewhere in the codebase
  // — see existing `as any` casts in page.tsx).
  restaurant: any;
  branch: any;
  /** The branches to choose from; empty unless there are two or more. */
  branches: BranchOption[];

  // Storefront CMS
  cms: StorefrontConfig;
  themeVars: React.CSSProperties;

  // Hero
  heroSlides: Array<{ src: string; headline?: string; subtext?: string; ctaLabel?: string; ctaHref?: string; mediaType?: 'image' | 'video'; videoSrc?: string; poster?: string; videoAutoplay?: boolean; videoLoop?: boolean; videoMuted?: boolean }>;
  heroImage: string;

  // Brand ribbon
  siblingCuisineCount: number;

  // Happy hour
  happyHourRules: Awaited<ReturnType<typeof loadRulesForRestaurant>>;
  happyHourEnds: ReturnType<typeof minutesUntilHappyHourEnds>;

  // Offers
  activeOffers: any[];

  // Menu
  categories: any[];
  combos: any[];
  topSellers: any[];
  fabCategories: CategoryFabEntry[];

  // Auth + favorites
  favRestaurant: { userId: string; restaurantId: string } | null;
  favItemSet: Set<string>;
  isAuthed: boolean;

  // Derived display state
  /** Plain average of published in-app ratings; null when there are none. */
  ratingValue: string | null;
  ratingCount: number;
  /** The FSSAI number to show, or null when it is missing, malformed or expired. */
  fssaiNumber: string | null;
  /** Approved by the platform and holding a valid FSSAI number with an expiry date that has not passed. */
  isVerified: boolean;
  dishCount: number;
  now: Date;

  /**
   * Whether the branch is currently inside its operating hours.
   * Used by the storefront to render the closed banner, grey out the menu,
   * and force checkout into scheduled-order mode.
   */
  openStatus: BranchOpenStatus;
  /** False while the restaurant has paused orders or is switched off. */
  acceptingOrders: boolean;
  canOrderForLater: boolean;
}

/**
 * `notServed`: what to show while the dish is outside its hours, or has no price anywhere (checkout refuses it).
 * `orderLater`: it may still go in the cart, for a time when it is served.
 */
export const dishHours = (dish: any, category: any, now: Date, canOrderForLater = false): { notServed: string | null; orderLater: boolean } => {
  const prices = [dish.price, ...(dish.variants ?? []).map((v: any) => v.price), ...(dish.modifierGroups ?? []).flatMap((g: any) => g.options.map((o: any) => o.priceDelta))];
  if (!prices.some((p) => Number(p) > 0)) return { notServed: 'Not available now', orderLater: false };
  const status = servedAtTime(dish, category, now);
  return {
    notServed: status.available ? null : formatNextOpenLabel(status, now) ?? 'Not available now',
    orderLater: canOrderForLater && !status.available && !!status.nextOpensAt,
  };
};

/** An address that lost its hyphens still opens from old links and printed QR codes. */
export async function movedOrNotFound(slug: string, rest = ''): Promise<never> {
  const plain = slug.replace(/-/g, '');
  if (plain !== slug && (await prisma.restaurant.count({ where: { slug: plain, status: 'ACTIVE' } }))) redirect(`/r/${plain}${rest}`);
  notFound();
}

async function staffOf(restaurantId: string): Promise<boolean> {
  const user = (await auth())?.user;
  return !!user && (user.role === 'ADMIN' || user.role === 'KITCHEN') && userCanAccessRestaurant(user.id, restaurantId);
}

export async function loadRestaurantPageData(slug: string, query = ''): Promise<RestaurantPageData> {
  // Include the umbrella brand (slug + name) so we can render the "Part of …"
  // ribbon without a second round-trip. `brand` is nullable — most restaurants
  // are solo and have no brandId set.
  const found = await prisma.restaurant.findUnique({
    where: { slug },
    include: { brand: { select: { slug: true, name: true } } }
  } as any) as any;
  if (!found) return movedOrNotFound(slug, query);
  // Its own staff may look at the page before Go live; placeOrder still refuses an order.
  if (found.status !== 'ACTIVE' && !(waitingToGoLive(found) && (await staffOf(found.id)))) return notFound();
  const restaurant = cleanRow(found);
  const cms = parseStorefrontConfig((restaurant as { storefrontConfig?: unknown }).storefrontConfig);
  restaurant.tagline = cms.branding.tagline || restaurant.tagline;

  // Count the brand's other active cuisines (excluding the current one) so
  // the ribbon can say "explore 5 sister cuisines". Skipped when no brand.
  const siblingCuisineCount: number = restaurant.brandId
    ? await prisma.restaurant.count({
        where: {
          brandId: restaurant.brandId,
          status: 'ACTIVE',
          id: { not: restaurant.id }
        } as any
      })
    : 0;

  // include: { hours } so we can compute the open/closed status without a
  // second round-trip. Hours come back as OperatingHours[] (7 rows max).
  const branchWhere = (where: object) => prisma.branch.findFirst({
    where: { restaurantId: restaurant.id, ...where },
    orderBy: STAFF_BRANCH_ORDER, // a paused branch is inactive, but its menu stays visible
    include: { hours: { orderBy: { dayOfWeek: 'asc' } } } as any,
  } as any) as any;
  const usable = await customerBranches(restaurant.id);
  const params = new URLSearchParams(query);
  const wanted = params.get('branch');
  // A branch of another restaurant, or one that is paused, empty or gone, is not served.
  if (wanted && !usable.some((b) => b.id === wanted)) {
    params.delete('branch');
    redirect(`/r/${slug}${params.size ? `?${params}` : ''}`);
  }
  // A new branch without dishes must not replace the menu of a paused one.
  const branch = (wanted && (await branchWhere({ id: wanted }))) || (await branchWhere({ menuItems: { some: {} } })) || (await branchWhere({}));
  if (!branch) return notFound();

  const now = new Date();
  // Branch operating-hours status. If the branch has no rows configured we
  // treat it as always-open (consistent with the resolver's legacy default).
  const hoursStatus = isBranchOpenAt((branch.hours ?? []) as any, now);
  const ordering = await branchOrdering(branch);
  const openStatus = ordering.open
    ? hoursStatus
    : { ...hoursStatus, isOpen: false, label: ordering.message, nextChangeAt: ordering.until ?? null };
  // While orders are paused or switched off, checkout refuses scheduled orders too.
  const canOrderForLater = ordering.open && restaurant.scheduledOrdersEnabled === true;
  // Happy-hour rules currently active for this restaurant.
  const happyHourRules = await loadRulesForRestaurant(restaurant.id, now);
  const happyHourEnds = minutesUntilHappyHourEnds(happyHourRules, now);
  // Active offers for this restaurant — platform-wide (restaurantId NULL) OR
  // scoped to this restaurant.
  const activeOffers = await (prisma as any).offer.findMany({
    where: {
      isActive: true,
      validFrom: { lte: now },
      OR: [{ validTo: null }, { validTo: { gt: now } }],
      challengeReward: { is: null }, // a reward code belongs to the customer who earned it
      AND: [{ OR: [{ restaurantId: null }, { restaurantId: restaurant.id }] }]
    },
    // Exactly what OfferCards shows; the rest of the row stays on the server.
    select: {
      id: true, name: true, description: true, type: true, code: true, percentOff: true, flatOff: true,
      maxDiscount: true, minOrderAmount: true, validTo: true, imageUrl: true, rewardConfig: true
    },
    orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
    take: 12
  });

  const [categoryRows, comboRows, topSellerRows] = await Promise.all([
    prisma.category.findMany({
      where: { branchId: branch.id, isActive: true },
      orderBy: { sortOrder: 'asc' },
      include: {
        menuItems: {
          where: { isAvailable: true },
          orderBy: { sortOrder: 'asc' },
          include: {
            availabilities: true,
            variants: { orderBy: { sortOrder: 'asc' } },
            modifierGroups: {
              orderBy: { sortOrder: 'asc' },
              include: { options: { orderBy: { sortOrder: 'asc' } } }
            }
          }
        },
        availabilities: true
      }
    }),
    prisma.combo.findMany({
      where: { branchId: branch.id, isAvailable: true },
      orderBy: { sortOrder: 'asc' },
      include: { items: { include: { menuItem: true } } }
    }),
    // Top sellers: most-ordered menu items in the past 30 days for this branch; more than are
    // shown, as some may be sold out or off the menu by now
    prisma.orderItem.groupBy({
      by: ['menuItemId'],
      _sum: { quantity: true },
      where: {
        menuItemId: { not: null },
        order: {
          branchId: branch.id,
          status: REVENUE_STATUS_FILTER,
          placedAt: { gte: new Date(Date.now() - 30 * 86_400_000) }
        }
      },
      orderBy: { _sum: { quantity: 'desc' } },
      take: cms.topSellers.limit * 3
    })
  ]);
  const categories = categoryRows.map((c) => ({ ...cleanRow(c), menuItems: c.menuItems.map(cleanRow) }));
  const combos = comboRows.filter(isComboOrderable).map((c) => ({
    ...cleanRow(c),
    items: c.items.map((i) => ({ ...i, menuItem: cleanRow(i.menuItem) }))
  }));
  // Taken from the menu: with sizes and add-ons, and never a dish that is sold out or taken off.
  const onMenu = new Map(categories.flatMap((c) => c.menuItems).map((m) => [m.id, m]));
  const topSellers = topSellerRows.flatMap((r) => {
    const dish = onMenu.get(r.menuItemId!);
    return dish ? [{ ...dish, soldCount: r._sum.quantity ?? 0 }] : [];
  });

  // Auth + favorites
  const session = await auth();
  const userId = session?.user?.id ?? null;
  const isAuthed = Boolean(userId);
  const [favRestaurant, favItemRows] = await Promise.all([
    userId
      ? prisma.favoriteRestaurant.findUnique({
          where: { userId_restaurantId: { userId, restaurantId: restaurant.id } }
        })
      : Promise.resolve(null),
    userId
      ? prisma.favoriteItem.findMany({
          where: { userId, menuItem: { branchId: branch.id } },
          select: { menuItemId: true }
        })
      : Promise.resolve([] as { menuItemId: string }[])
  ]);
  const favItemSet = new Set(favItemRows.map((r) => r.menuItemId));

  const heroImage = restaurant.coverImageUrl || restaurant.logoUrl || FOOD_FALLBACK;
  const heroSlides =
    cms.hero.type === 'carousel' && cms.hero.slides.length > 0
      ? cms.hero.slides
      : cms.hero.type === 'cover' && cms.hero.coverMediaType === 'video' && cms.hero.coverVideoSrc
        ? [{
            src: cms.hero.coverPoster || heroImage,
            mediaType: 'video' as const,
            videoSrc: cms.hero.coverVideoSrc,
            poster: cms.hero.coverPoster || heroImage,
            videoAutoplay: cms.hero.coverVideoAutoplay ?? true,
            videoLoop: cms.hero.coverVideoLoop ?? true,
            videoMuted: cms.hero.coverVideoMuted ?? true,
          }]
        : [];
  const dishCount = categories.reduce((s, c) => s + c.menuItems.length, 0);

  // Floating categories FAB entries — projected from the same `categories`
  // query so availability + counts match what MenuClient renders.
  const fabCategories: CategoryFabEntry[] = categories
    .filter((c) => c.menuItems.length > 0)
    .map((c) => {
      const status = isCategoryAvailableNow({
        id: c.id,
        name: c.name,
        isActive: c.isActive,
        scheduleEnabled: c.scheduleEnabled,
        availabilities: c.availabilities
      });
      return {
        id: c.id,
        name: c.name,
        slug: c.slug,
        itemCount: c.menuItems.length,
        available: status.available,
        nextOpenLabel: status.available ? null : formatNextOpenLabel(status)
      };
    });
  const feedback = await prisma.orderFeedback.aggregate({
    _avg: { overallRating: true },
    _count: { overallRating: true },
    where: publishedRatingWhere(restaurant.id),
  });
  const ratingCount = feedback._count.overallRating ?? 0;
  const ratingValue = ratingCount > 0 ? (feedback._avg.overallRating ?? 0).toFixed(1) : null;
  const fssaiNumber = publicFssai(branch.fssaiLicenseNumber, branch.fssaiExpiresOn);
  const isVerified = restaurant.approvedAt != null && fssaiBlocker(branch.fssaiLicenseNumber, branch.fssaiExpiresOn, now) === null;

  // Theme CSS variables (accent/secondary/radius/font) applied on the wrapper
  // so the CMS-driven sections (announcement, about, blocks, CTAs, social) pick
  // up the restaurant's chosen palette without overriding global tokens.
  const themeVars = themeStyleVars(cms) as React.CSSProperties;

  return {
    restaurant,
    branch,
    branches: branchChoices(usable, branch),
    cms,
    themeVars,
    heroSlides,
    heroImage,
    siblingCuisineCount,
    happyHourRules,
    happyHourEnds,
    activeOffers,
    categories,
    combos,
    topSellers,
    fabCategories,
    favRestaurant,
    favItemSet,
    isAuthed,
    ratingValue,
    ratingCount,
    fssaiNumber,
    isVerified,
    dishCount,
    now,
    openStatus,
    acceptingOrders: ordering.open,
    canOrderForLater
  };
}
