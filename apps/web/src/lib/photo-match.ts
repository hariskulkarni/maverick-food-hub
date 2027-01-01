import { nameWords } from './menu-names';

/** Words cameras and phones add to a file name. */
const NOISE = /^(img|image|photo|pic|picture|dsc|copy|final|new|edited|jpg|jpeg|png|webp|gif|avif|\d+)$/;

/**
 * The dish a photo most likely shows, from its file name; null when no dish, or more than one, fits.
 * "Paneer_Tikka (1).jpg" fits Paneer Tikka. `sure` only when the whole name is there: "paneer.jpg" is a guess.
 */
export function matchPhoto<T extends { id: string; name: string }>(filename: string, dishes: T[]): { dish: T; sure: boolean } | null {
  const file = nameWords(filename.replace(/\.[^.]+$/, ''));
  const exact = dishes.filter((d) => nameWords(d.name).join(' ') === file.join(' '));
  if (exact.length > 0) return exact.length === 1 ? { dish: exact[0]!, sure: true } : null;
  const cleaned = file.filter((w) => !NOISE.test(w));
  if (cleaned.length === 0) return null;
  const scored = dishes.map((dish) => {
    const all = nameWords(dish.name);
    const name = all.filter((w) => !NOISE.test(w));
    const shared = new Set(cleaned.filter((w) => name.includes(w))).size;
    const sure = file.filter((w) => !NOISE.test(w) || all.includes(w)).join(' ') === all.join(' ');
    return { dish, sure, score: (2 * shared) / (cleaned.length + name.length) };
  }).sort((a, b) => Number(b.sure) - Number(a.sure) || b.score - a.score);
  const [best, next] = scored;
  return best && best.score >= 0.6 && (best.score !== next?.score || best.sure !== next.sure) ? { dish: best.dish, sure: best.sure } : null;
}
