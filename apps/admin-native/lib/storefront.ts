/**
 * The restaurant's page as the website keeps it (apps/web: server/storefront-cms.ts) and what the app checks before saving it.
 * Pure: tests/unit/admin-app-storefront.test.ts of the website runs this file.
 */
export type Media = 'image' | 'video';
export interface Slide {
  src: string; headline?: string; subtext?: string; ctaLabel?: string; ctaHref?: string;
  mediaType?: Media; videoSrc?: string; poster?: string; videoAutoplay?: boolean; videoLoop?: boolean; videoMuted?: boolean;
}
export type BlockType = 'richtext' | 'image' | 'gallery' | 'cta' | 'embed' | 'spacer';
export interface Block {
  id: string; type: BlockType; position: 'top' | 'bottom'; align: 'left' | 'center' | 'right'; title?: string;
  body?: string; src?: string; alt?: string; ctaLabel?: string; ctaHref?: string; images?: string[]; embedUrl?: string; height?: number;
}
export type Social = 'instagram' | 'facebook' | 'twitter' | 'youtube' | 'whatsapp' | 'website';
export interface Config {
  hero: {
    type: 'cover' | 'carousel'; transition: 'slide' | 'fade' | 'zoom'; autoplayMs: number; slides: Slide[]; width: string; height: string; imageFit: string; imagePosition: string;
    coverMediaType?: Media; coverVideoSrc?: string; coverPoster?: string; coverVideoAutoplay?: boolean; coverVideoLoop?: boolean; coverVideoMuted?: boolean;
  };
  branding: { tagline: string; accentColor: string; logoDisplay: { fit: string; shape: string; padding: number; background: string } };
  theme: { secondaryColor: string; fontPair: 'modern' | 'classic' | 'playful' | 'editorial'; buttonRadius: 'sharp' | 'rounded' | 'pill'; cardStyle: string };
  announcement: { enabled: boolean; text: string; linkLabel: string; linkHref: string; bgColor: string; textColor: string };
  about: { enabled: boolean; title: string; body: string; imageSrc: string };
  topSellers: { enabled: boolean; eyebrow: string; heading: string; subheading: string; limit: number; showRankBadge: boolean; showSoldCount: boolean };
  combos: { enabled: boolean; eyebrow: string; heading: string; subheading: string; limit: number; showComboBadge: boolean };
  social: Partial<Record<Social, string>>;
  seo: { metaTitle: string; metaDescription: string; ogImage: string };
  footer: { text: string };
  blocks: Block[];
  infoBar: {
    showOpen: boolean; showEta: boolean; showRating: boolean; showLocation: boolean; showVerified: boolean;
    etaMode: 'auto' | 'range' | 'fixed'; etaRangeMin: number; etaRangeMax: number; etaFixedLabel: string;
  };
  layout: { showSearch: boolean; showFilters: boolean; showOffersStrip: boolean; menuLayout: 'list' | 'grid' };
}
export interface PageCategory { id: string; name: string; sortOrder: number; isActive: boolean; itemCount: number }
export interface PageItem { id: string; name: string; sortOrder: number; isAvailable: boolean; isFeatured: boolean }

export const MAX_SLIDES = 10, MAX_BLOCKS = 30, MAX_GALLERY = 12;
export const SECTIONS = [
  { id: 'hero', label: 'Top of the page' }, { id: 'identity', label: 'Who you are' }, { id: 'theme', label: 'Colours and letters' }, { id: 'blocks', label: 'Extra parts' }, { id: 'menu', label: 'Menu layout' },
] as const;
export type Section = (typeof SECTIONS)[number]['id'];
export const BLOCKS: Record<BlockType, string> = { richtext: 'Text', image: 'Picture', gallery: 'Several pictures', cta: 'Text with a button', embed: 'Video or map', spacer: 'Empty space' };

export const COLOUR = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const within = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;

/** What the server would change without a word, such as a wrong colour: the first one, or null. */
export function designProblem(c: Config): string | null {
  const colours = [c.branding.accentColor, c.branding.logoDisplay.background, c.theme.secondaryColor, c.announcement.bgColor, c.announcement.textColor];
  if (!colours.every((x) => COLOUR.test(x))) return 'One colour is not complete. Write # and six letters or digits.';
  if (!within(c.hero.autoplayMs, 0, 30_000)) return 'Seconds for each slide: type 0 to 30.';
  if (!within(c.infoBar.etaRangeMin, 1, 240) || !within(c.infoBar.etaRangeMax, 1, 240)) return 'Delivery minutes: type 1 to 240.';
  if (!within(c.topSellers.limit, 1, 12) || !within(c.combos.limit, 1, 12)) return 'How many to show: type 1 to 12.';
  if (!within(c.branding.logoDisplay.padding, 0, 24)) return 'Space round the logo: type 0 to 24.';
  return c.blocks.some((b) => b.height !== undefined && !within(b.height, 8, 240)) ? 'Height of an empty space: type 8 to 240.' : null;
}

/** What the server leaves out because its picture or address is missing. */
export const incomplete = (c: Config): string[] => [
  ...c.hero.slides.flatMap((s, i) => ((s.mediaType === 'video' ? s.videoSrc || s.src : s.src)?.trim() ? [] : [`Slide ${i + 1}`])),
  ...c.blocks.flatMap((b, i) => ((b.type === 'image' && !b.src?.trim()) || (b.type === 'gallery' && !b.images?.some((x) => x.trim())) || (b.type === 'embed' && !b.embedUrl?.trim()) ? [`Part ${i + 1}`] : [])),
];

/** The groups that differ from what was loaded, so a save never undoes another group somebody changed meanwhile. */
export const changedGroups = (from: Config, to: Config): Partial<Config> =>
  Object.fromEntries(Object.entries(to).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(from[k as keyof Config])));

export const newBlock = (type: BlockType): Block => ({ id: `blk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`, type, position: 'bottom', align: 'left' });

/** Size of the top banner on a phone screen 360 wide and 720 high, as the website's classes make it. */
export const PHONE = { width: 360, height: 720 };
const INSET: Record<string, number> = { 'full-bleed': 0, 'wide-95': 9 };
const TALL: Record<string, number> = { compact: 176, standard: 224, tall: 288, 'half-screen': 360, 'full-screen': 648 };
const RATIO: Record<string, number> = { cinematic: 21 / 9, wide: 2, classic: 16 / 9 };
export function bannerOnPhone(width: string, height: string) {
  const w = PHONE.width - 2 * (INSET[width] ?? 16);
  return { width: w, height: Math.round(TALL[height] ?? w / (RATIO[height] ?? 2)), rounded: width !== 'full-bleed' };
}
