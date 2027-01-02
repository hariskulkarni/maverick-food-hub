/** The page /restaurants of the website (apps/web: server/discovery-cms.ts): its settings, the choices, and what a save would change. Pure: the website's tests run it. */
export interface Slide {
  src: string; alt: string; href: string; fallback: string; enabled: boolean; eyebrow: string; headline: string; subtext: string; ctaLabel: string; ctaHref: string; ctaStyle: string; objectFit: string; focalPoint: string; overlayPosition: string;
  overlayDarkness: number; mediaType: string; videoSrc: string; poster: string; videoAutoplay: boolean; videoLoop: boolean; videoMuted: boolean;
}
export interface Tile { slug: string; label: string; image: string; alt: string; enabled: boolean; title: string; tagline: string; heroImage: string; metaTitle: string; metaDescription: string }
export interface Column { title: string; links: { label: string; href: string }[] }
/** Fields the app does not show go back to the server as they came. */
export interface Config {
  carousel: { enabled: boolean; autoplayMs: number; arrowOpacity: number; transition: string; transitionMs: number; width: string; height: string; slides: Slide[] };
  topOffers: { enabled: boolean; heading: string; subheading: string; limit: number; autoplay: boolean; loop: boolean; showArrows: boolean; showDots: boolean; pauseOnHover: boolean; autoplayMs: number; pinnedOfferIds: string[] };
  whatsOnYourMind: { enabled: boolean; heading: string; tiles: Tile[] };
  restaurantsNearby: { enabled: boolean; eyebrow: string; heading: string; subheading: string; defaultSort: string; featuredRestaurantIds: string[] };
  footer: { enabled: boolean; tagline: string; blurb: string; social: Record<(typeof SOCIAL)[number], string>; columns: Column[]; legalLeft: string; legalRight: string };
  seo: { metaTitle: string; metaDescription: string; keywords: string; ogImage: string };
}
export type Section = keyof Config;
export const SECTIONS: { id: Section; label: string }[] = [
  { id: 'carousel', label: 'Banners' }, { id: 'topOffers', label: 'Top offers' }, { id: 'whatsOnYourMind', label: 'Food tiles' }, { id: 'restaurantsNearby', label: 'Restaurant list' }, { id: 'footer', label: 'Foot of the page' }, { id: 'seo', label: 'Search engines' },
];
const option = (pairs: string[][]) => pairs.map(([id, label]) => ({ id: id!, label: label! }));
export const WIDTHS = option([['full-bleed', 'Edge to edge'], ['wide-95', 'Wide, small side space'], ['container', 'As wide as the page text'], ['card', 'Card with round corners'], ['narrow', 'Narrow'], ['reading', 'Medium'], ['mobile-gutter', 'Edge to edge, side space on phones']]);
export const HEIGHTS = option([['compact', 'Low'], ['standard', 'Normal'], ['tall', 'High'], ['cinematic', 'Very wide (21:9)'], ['wide', 'Wide (2:1)'], ['classic', 'Classic (16:9)'], ['half-screen', 'Half the screen'], ['full-screen', 'The whole screen']]);
export const TRANSITIONS = option([['slide', 'Slide'], ['fade', 'Fade'], ['zoom', 'Zoom'], ['kenBurns', 'Slow zoom']]);
export const FITS = option([['contain', 'Whole picture'], ['cover', 'Fill, may cut the edges'], ['none', 'Original size']]);
export const PLACES = option([['bottom-left', 'Below, left'], ['bottom-center', 'Below, middle'], ['bottom-right', 'Below, right'], ['center', 'Middle'], ['top-left', 'Above, left'], ['top-center', 'Above, middle'], ['top-right', 'Above, right']]);
export const BUTTONS = option([['primary', 'Filled'], ['secondary', 'Soft'], ['outline', 'Outline']]);
export const SOCIAL = ['twitter', 'instagram', 'facebook', 'linkedin', 'youtube'] as const;
export const MAX = { slides: 12, tiles: 30, columns: 6, links: 10, ids: 50 } as const;
export const NEW_SLIDE: Slide = {
  src: '', alt: '', href: '', fallback: 'from-[#ff5a2c] via-[#ff3b30] to-[#e0286f]', enabled: true, eyebrow: '', headline: '', subtext: '', ctaLabel: '', ctaHref: '', ctaStyle: 'primary', objectFit: 'contain', focalPoint: 'center', overlayPosition: 'bottom-left',
  overlayDarkness: 60, mediaType: 'image', videoSrc: '', poster: '', videoAutoplay: true, videoLoop: true, videoMuted: true,
};
export const NEW_TILE: Tile = { slug: '', label: '', image: '', alt: '', enabled: true, title: '', tagline: '', heroImage: '', metaTitle: '', metaDescription: '' };

/** As the website's cmsUrl: an address of another kind is dropped. */
const addressOk = (a: string) => !/^[a-z][a-z0-9+.-]*:/i.test(a.trim()) || /^(https?|mailto|tel|sms|whatsapp):/i.test(a.trim());
export const slideProblem = (s: Slide): string | null => {
  if (s.mediaType === 'video' ? !s.videoSrc.trim() && !s.src.trim() : !s.src.trim()) return s.mediaType === 'video' ? 'Add the video, or its address.' : 'Add the picture.';
  return [s.videoSrc, s.href, s.ctaHref].every(addressOk) ? null : 'An address starts with / or https://';
};
/** As the server makes the address of a tile. */
export const tileSlug = (t: Pick<Tile, 'slug' | 'label'>) => t.slug.slice(0, 64).trim().toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/^-+|-+$/g, '') || t.label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
export const tileProblem = (t: Tile): string | null => (!t.label.trim() ? 'Add the name of the tile.' : !tileSlug(t) ? 'Add a web address with small letters.' : null);
export const columnProblem = (c: Column): string | null => (!c.title.trim() ? 'Add the title of the column.' : c.links.some((l) => !l.label.trim() || !l.href.trim() || !addressOk(l.href)) ? 'Every link needs words and an address.' : null);
/** The server leaves incomplete parts out without a word, so the app refuses them. */
export function configProblem(c: Config): string | null {
  const say = (what: string, i: number, p: string | null) => p && `${what} ${i + 1}: ${p}`;
  for (const [i, s] of c.carousel.slides.entries()) { const p = say('Banner', i, slideProblem(s)); if (p) return p; }
  for (const [i, t] of c.whatsOnYourMind.tiles.entries()) { const p = say('Tile', i, tileProblem(t)); if (p) return p; }
  const slugs = c.whatsOnYourMind.tiles.map(tileSlug);
  if (new Set(slugs).size < slugs.length) return 'Two tiles have the same web address.';
  for (const [i, x] of c.footer.columns.entries()) { const p = say('Column', i, columnProblem(x)); if (p) return p; }
  return null;
}
/** Tiles with the same name and a new address: the old page then leads to the new one. */
export const renames = (before: Config, after: Config): { from: string; to: string }[] => before.whatsOnYourMind.tiles.flatMap((old) => {
  const now = after.whatsOnYourMind.tiles.find((t) => t.label.trim().toLowerCase() === old.label.trim().toLowerCase());
  return now && tileSlug(old) && tileSlug(now) !== tileSlug(old) ? [{ from: tileSlug(old), to: tileSlug(now) }] : [];
});
export const changedSections = (before: Config, after: Config) => SECTIONS.filter((s) => JSON.stringify(before[s.id]) !== JSON.stringify(after[s.id]));
