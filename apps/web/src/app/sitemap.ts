import type { MetadataRoute } from 'next';
import { prisma } from '@/server/db';
import { getDiscoveryConfig } from '@/server/discovery-cms';

// Without this the list of restaurants stays as it was when the site was built.
export const revalidate = 3600;

const SITE = 'https://flavrly.in';

// Static info/marketing pages that actually exist under src/app/(customer).
const STATIC_PATHS = [
  '',
  '/restaurants',
  '/about',
  '/contact',
  '/faq',
  '/privacy',
  '/terms',
  '/refunds',
  '/delivery',
  '/pricing',
  '/cookies',
  '/careers',
  '/partner-terms',
  '/rider-app',
  '/dine-in',
  '/signup/restaurant',
  '/signup/rider'
] as const;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();

  const staticEntries: MetadataRoute.Sitemap = STATIC_PATHS.map((path) => ({
    url: `${SITE}${path}`,
    lastModified: now,
    changeFrequency: path === '' || path === '/restaurants' ? 'daily' : 'monthly',
    priority: path === '' ? 1 : path === '/restaurants' ? 0.9 : 0.4
  }));

  // Every active storefront. `updatedAt` may be absent on a stale client — fall
  // back to `now` defensively.
  const restaurants = await prisma.restaurant.findMany({
    where: { status: 'ACTIVE' },
    select: { slug: true, updatedAt: true } as any
  });

  const restaurantEntries: MetadataRoute.Sitemap = restaurants.map((r: any) => ({
    url: `${SITE}/r/${r.slug}`,
    lastModified: r.updatedAt ?? now,
    changeFrequency: 'weekly',
    priority: 0.8
  }));

  const [config, brands] = await Promise.all([
    getDiscoveryConfig(),
    prisma.brand.findMany({ where: { status: 'ACTIVE' }, select: { slug: true, updatedAt: true } })
  ]);
  const categoryEntries: MetadataRoute.Sitemap = config.whatsOnYourMind.tiles
    .filter((t) => t.enabled !== false)
    .map((t) => ({ url: `${SITE}/category/${t.slug}`, lastModified: now, changeFrequency: 'weekly', priority: 0.6 }));
  const brandEntries: MetadataRoute.Sitemap = brands.map((b) => ({
    url: `${SITE}/brand/${b.slug}`,
    lastModified: b.updatedAt,
    changeFrequency: 'weekly',
    priority: 0.6
  }));

  return [...staticEntries, ...restaurantEntries, ...categoryEntries, ...brandEntries];
}
