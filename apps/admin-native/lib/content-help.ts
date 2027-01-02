/** Help articles for the people who write them: what the server sends, and what is sent back. Pure: the website's tests run it. */
export type Audience = 'RESTAURANT_ADMIN' | 'KITCHEN' | 'RIDER' | 'CUSTOMER' | 'ALL';
export const AUDIENCES: { id: Audience; name: string }[] = [{ id: 'RESTAURANT_ADMIN', name: 'Restaurant admin' }, { id: 'KITCHEN', name: 'Kitchen' }, { id: 'RIDER', name: 'Rider' }, { id: 'CUSTOMER', name: 'Customer' }, { id: 'ALL', name: 'Everyone' }];
export const audienceName = (a: string) => AUDIENCES.find((x) => x.id === a)?.name ?? a;
export type Lang = 'en' | 'hi' | 'te';
export const LANGS: { id: Lang; label: string }[] = [{ id: 'en', label: 'English' }, { id: 'hi', label: 'Hindi' }, { id: 'te', label: 'Telugu' }];
export const langName = (l: string) => LANGS.find((x) => x.id === l)?.label ?? l;

export interface Article {
  id: string; slug: string; language: Lang; title: string; summary: string; body: string; audience: Audience[]; tags: string[]; status: 'DRAFT' | 'PUBLISHED'; appArea: string | null;
  relatedSlugs: string[]; sortOrder: number; version: number; viewCount: number; categoryId: string | null; updatedAt: string;
}
export interface Category { id: string; slug: string; title: string; description: string | null; audience: Audience; sortOrder: number; articleCount?: number }
export interface Version { id: string; version: number; title: string; summary: string; body: string; note: string | null; authorName: string | null; createdAt: string }

export interface ArticleDraft { slug: string; language: Lang; title: string; summary: string; body: string; audience: Audience[]; tags: string; appArea: string; relatedSlugs: string; categoryId: string; sortOrder: string }
export const NEW_ARTICLE: ArticleDraft = { slug: '', language: 'en', title: '', summary: '', body: '', audience: ['RESTAURANT_ADMIN'], tags: '', appArea: '', relatedSlugs: '', categoryId: '', sortOrder: '0' };
export const articleDraft = (a: Article): ArticleDraft => ({
  slug: a.slug, language: a.language, title: a.title, summary: a.summary, body: a.body, audience: a.audience, tags: a.tags.join(', '), appArea: a.appArea ?? '', relatedSlugs: a.relatedSlugs.join(', '), categoryId: a.categoryId ?? '', sortOrder: String(a.sortOrder),
});
const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function articleProblem(d: ArticleDraft): string | null {
  const slug = d.slug.trim();
  const related = list(d.relatedSlugs);
  if (d.title.trim().length < 3) return 'The title needs at least 3 letters.';
  if (slug.length < 2 || !SLUG.test(slug)) return 'The web address needs small letters and digits, with hyphens between words.';
  if (d.summary.trim().length < 3) return 'The summary needs at least 3 letters.';
  if (!d.body.trim()) return 'Write the article first.';
  if (!d.audience.length) return 'Choose who it is for.';
  if (list(d.tags).length > 20 || list(d.tags).some((t) => t.length > 40)) return 'Use at most 20 tags of 40 letters.';
  if (related.length > 10 || related.some((r) => !SLUG.test(r))) return 'Related articles are at most 10 web addresses, for example print-a-bill.';
  return null;
}
export const articleBody = (d: ArticleDraft) => ({
  slug: d.slug.trim(), language: d.language, title: d.title.trim(), summary: d.summary.trim(), body: d.body, audience: d.audience, tags: list(d.tags).map((t) => t.toLowerCase()), appArea: d.appArea.trim() || null, relatedSlugs: list(d.relatedSlugs),
  categoryId: d.categoryId || null, sortOrder: Math.min(10_000, Number(d.sortOrder) || 0),
});
