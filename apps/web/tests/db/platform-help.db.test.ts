/** Articles about the platform's own screens reach super admins only, in lists, by link and in search. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { prisma } from '@/server/db';
import { getArticle, listArticles } from '@/server/help/articles';
import { ALL_AUDIENCES, audiencesForRole } from '@/server/help/audience';
import { searchArticles } from '@/server/help/search';

const article = (slug: string, appArea: string | null) => ({
  slug, appArea, language: 'en' as const, title: `Zebrafish ${slug}`, summary: 'zebrafish', body: 'zebrafish text',
  audience: ['ALL' as const], status: 'PUBLISHED' as const,
});
const slugs = ['zf-platform', 'zf-orders', 'zf-loose'];
const clean = () => prisma.helpArticle.deleteMany({ where: { slug: { in: slugs } } });
const mine = (rows: { slug: string }[]) => rows.map((r) => r.slug).filter((s) => slugs.includes(s)).sort();

beforeAll(async () => {
  await clean();
  await prisma.helpArticle.createMany({ data: [article('zf-platform', 'platform.bugs'), article('zf-orders', 'customer.orders'), article('zf-loose', null)] });
});
afterAll(clean);

it.each([null, 'CUSTOMER', 'ADMIN', 'KITCHEN', 'RIDER'])('hidden from %s', async (role) => {
  const audiences = audiencesForRole(role);
  expect(mine(await listArticles({ audiences, language: 'en', limit: 200 }))).toEqual(['zf-loose', 'zf-orders']);
  expect(await getArticle('zf-platform', audiences, 'en')).toBeNull();
  expect(mine((await searchArticles('zebrafish', { audiences, language: 'en' })).hits)).toEqual(['zf-loose', 'zf-orders']);
  expect(mine((await searchArticles('zebrafsh', { audiences, language: 'en' })).hits)).not.toContain('zf-platform');
});

it('shown to a super admin', async () => {
  expect((await getArticle('zf-platform', ALL_AUDIENCES, 'en'))?.slug).toBe('zf-platform');
  expect(mine((await searchArticles('zebrafish', { audiences: ALL_AUDIENCES, language: 'en' })).hits)).toEqual([...slugs].sort());
});

it('links a reader cannot open become plain text', async () => {
  const body = '[mine](help:zf-loose) [theirs](help:zf-platform) [team](/admin/team) [board](/kitchen)\n\n- [console](/platform)';
  await prisma.helpArticle.update({ where: { slug_language: { slug: 'zf-orders', language: 'en' } }, data: { body } });
  const links = async (role: string) =>
    JSON.stringify((await getArticle('zf-orders', audiencesForRole(role), 'en'))!.blocks).match(/"href":"[^"]+/g)!.map((h) => h.slice(8));
  expect(await links('KITCHEN')).toEqual(['help:zf-loose', '/kitchen']);
  expect(await links('ADMIN')).toEqual(['help:zf-loose', '/admin/team', '/kitchen']);
  expect(await links('SUPER_ADMIN')).toHaveLength(5);
});

it('the offers strip filter is a valid query', async () => {
  await expect(prisma.offer.findMany({ where: { AND: [{ OR: [{ restaurantId: null }, { restaurant: { status: 'ACTIVE' } }] }] }, take: 1 })).resolves.toBeDefined();
});
