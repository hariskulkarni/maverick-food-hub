import { afterAll, beforeAll, expect, it, vi } from 'vitest';

vi.mock('@/server/auth', () => ({ auth: vi.fn() }));

import { prisma } from '@/server/db';
import { movedOrNotFound } from '@/app/(customer)/r/[slug]/page-data';
import RestaurantPage from '@/app/(customer)/r/[slug]/page';
import ReviewsPage from '@/app/(customer)/r/[slug]/reviews/page';

const slug = `oldlink${Date.now()}`;
beforeAll(async () => { 
  await prisma.restaurant.create({ data: { slug, name: 'Old link', status: 'ACTIVE', owner: { create: { email: `${slug}@example.test`, name: 'Owner' } } } });
 });
afterAll(async () => { 
  await prisma.restaurant.deleteMany({ where: { slug } });
  await prisma.user.deleteMany({ where: { email: `${slug}@example.test` } });
 });

it('an old address with hyphens opens the new one', async () => {
  await expect(movedOrNotFound(slug.replace('oldlink', 'old-link-'), '/reserve')).rejects.toMatchObject({ digest: expect.stringContaining(`/r/${slug}/reserve`) });
});

it('a printed code with hyphens keeps its coupon or table, and the pages below the menu move too', async () => {
  const params = Promise.resolve({ slug: slug.replace('oldlink', 'old-link-') });
  await expect(RestaurantPage({ params, searchParams: Promise.resolve({ code: 'A B', table: '4' }) })).rejects.toMatchObject({ digest: expect.stringContaining(`/r/${slug}?code=A+B&table=4;`) });
  await expect(ReviewsPage({ params })).rejects.toMatchObject({ digest: expect.stringContaining(`/r/${slug}/reviews;`) });
});

it('an unknown address is still not found', async () => {
  for (const s of ['no-such-place', slug]) await expect(movedOrNotFound(s)).rejects.toMatchObject({ digest: expect.not.stringContaining('/r/') });
});
