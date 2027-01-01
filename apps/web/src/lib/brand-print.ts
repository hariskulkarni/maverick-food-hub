/**
 * The Flavrly logo and colours for things that are not a web page: tickets, PDFs and spreadsheets.
 * Same drawing as components/brand/logo.tsx, as plain paths. Used by server and browser.
 */
import { brand } from './brand';

/** The light theme of globals.css as hex. */
export const PRINT_COLOURS = { primary: '#D11A3B', ink: '#2B1725', muted: '#76606F', border: '#EDE3E6', tint: '#F5F0F1' } as const;

export const LOGO = {
  width: 228,
  height: 64,
  square: 'M16 0H48A16 16 0 0 1 64 16V48A16 16 0 0 1 48 64H16A16 16 0 0 1 0 48V16A16 16 0 0 1 16 0Z',
  letter: 'M27 17H40A4 4 0 0 1 40 25H31V29H34.5A3.5 3.5 0 0 1 34.5 36H31V43A4 4 0 0 1 23 43V21A4 4 0 0 1 27 17Z',
  dot: 'M38 43.5A5.5 5.5 0 1 0 49 43.5A5.5 5.5 0 1 0 38 43.5Z',
  /** "Flavrly" in Plus Jakarta Sans ExtraBold. */
  word: 'M81.2 48.5V12.7H105.6V19.2H88.6V28.3H103.2V34.8H88.6V48.5ZM107.9 48.5V12.2H115.1V48.5ZM127.5 49.1Q124.7 49.1 122.6 48.2Q120.5 47.3 119.4 45.5Q118.3 43.8 118.3 41.5Q118.3 39.3 119.3 37.6Q120.3 35.9 122.4 34.7Q124.5 33.6 127.6 33.1L135.6 31.8V37.1L128.9 38.3Q127.4 38.6 126.6 39.3Q125.8 40 125.8 41.3Q125.8 42.5 126.7 43.1Q127.6 43.8 128.9 43.8Q130.7 43.8 132 43Q133.4 42.3 134.1 40.9Q134.9 39.6 134.9 38V31.2Q134.9 29.7 133.7 28.7Q132.5 27.7 130.5 27.7Q128.6 27.7 127.1 28.8Q125.7 29.8 125 31.6L119.2 28.8Q120 26.6 121.7 25Q123.4 23.4 125.7 22.6Q128.1 21.7 130.8 21.7Q134.2 21.7 136.7 22.9Q139.2 24.1 140.7 26.3Q142.1 28.4 142.1 31.2V48.5H135.4V44.3L137 44Q135.8 45.7 134.4 46.8Q133.1 48 131.3 48.5Q129.6 49.1 127.5 49.1ZM154.6 48.5 144.3 22.3H152.1L159.2 42.1H156.2L163.4 22.3H171.2L160.8 48.5ZM173.4 48.5V22.3H180.1V28.6L179.6 27.7Q180.5 24.4 182.5 23.2Q184.5 22 187.2 22H188.7V28.2H186.5Q183.8 28.2 182.2 29.9Q180.6 31.5 180.6 34.4V48.5ZM190.9 48.5V12.2H198.1V48.5ZM206.5 59.1Q205.4 59.1 204.3 58.9Q203.2 58.7 202.4 58.2V52.3Q203.1 52.5 204 52.7Q204.9 52.8 205.7 52.8Q207.8 52.8 208.7 51.8Q209.6 50.9 210.2 49.6L212 45.5L211.9 51.5L200.4 22.3H208.1L215.7 43.1H212.8L220.5 22.3H228.2L217 50.9Q215.9 53.6 214.4 55.5Q212.8 57.3 210.9 58.2Q208.9 59.1 206.5 59.1Z',
};

/** Pure black, for thermal paper: the letter and the dot are cut out of the square. No grey, no thin lines. */
export const blackLogoSvg = (height: number) =>
  `<svg viewBox="0 0 ${LOGO.width} ${LOGO.height}" width="${Math.round((height * LOGO.width) / LOGO.height)}" height="${height}" role="img" aria-label="Flavrly"><path fill-rule="evenodd" d="${LOGO.square}${LOGO.letter}${LOGO.dot}"/><path d="${LOGO.word}"/></svg>`;

/** flavrly.in */
export const BRAND_SITE = brand.url.replace(/^https?:\/\//, '');
