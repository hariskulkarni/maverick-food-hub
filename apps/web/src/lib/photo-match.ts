const words = (s: string) => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/&/g, ' and ').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Words cameras and phones add to a file name. */
const NOISE = /^(img|image|photo|pic|picture|dsc|copy|final|new|edited|jpg|jpeg|png|webp|gif|avif|\d+)$/;

/**
 * The dish a photo most likely shows, from its file name; null when no dish, or more than one, fits.
 * "Paneer_Tikka (1).jpg" fits Paneer Tikka.
 */
export function matchPhoto<T extends { id: string; name: string }>(filename: string, dishes: T[]): T | null {
  const file = words(filename.replace(/\.[^.]+$/, ''));
  const exact = dishes.filter((d) => words(d.name).join(' ') === file.join(' '));
  if (exact.length > 0) return exact.length === 1 ? exact[0]! : null;
  const cleaned = file.filter((w) => !NOISE.test(w));
  if (cleaned.length === 0) return null;
  const scored = dishes.map((dish) => {
    const name = words(dish.name).filter((w) => !NOISE.test(w));
    const shared = new Set(cleaned.filter((w) => name.includes(w))).size;
    return { dish, score: (2 * shared) / (cleaned.length + name.length) };
  }).sort((a, b) => b.score - a.score);
  const [best, next] = scored;
  return best && best.score >= 0.6 && best.score !== next?.score ? best.dish : null;
}
