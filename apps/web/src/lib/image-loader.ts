/**
 * next/image loader: asks for the size the screen needs instead of the original file.
 * Our own uploads and banners go through /img/<width>/…; Unsplash resizes by itself.
 */
export const IMAGE_WIDTHS = [16, 32, 48, 64, 96, 128, 256, 384, 640, 750, 828, 1080, 1200, 1920, 2048, 3840];

/** The only paths /img resizes. The route checks the same pattern. */
export const RESIZABLE = /^\/(?:uploads|banners)\/(?!rider-kyc\/)(?:[A-Za-z0-9_-][\w.-]*\/)*[A-Za-z0-9_-][\w.-]*\.(?:jpe?g|png|webp|avif)$/i;

export default function imageLoader({ src, width, quality }: { src: string; width: number; quality?: number }): string {
  if (RESIZABLE.test(src)) return `/img/${width}${src}`;
  if (/^https:\/\/(?:images|plus)\.unsplash\.com\//.test(src)) {
    const url = new URL(src);
    url.searchParams.set('w', String(width));
    url.searchParams.set('q', String(quality ?? 75));
    return url.toString();
  }
  // shortcut: other hosts (S3/CDN) are served at full size, add their resizing here when IMAGE_CDN_HOST is used.
  return src;
}

/** srcSet for a plain <img>, or undefined when the source cannot be resized. */
export function imageSrcSet(src: string, widths = [640, 828, 1200, 1920]): string | undefined {
  if (imageLoader({ src, width: 1 }) === src) return undefined;
  return widths.map((width) => `${imageLoader({ src, width })} ${width}w`).join(', ');
}
