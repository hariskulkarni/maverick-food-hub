/** Comparing the names of categories, dishes, sizes and add-ons that people type. */

/** A name as it is saved: one space between words, none around it, accents and vowel signs written one way. */
export const tidyName = (v: unknown) => String(v ?? '').normalize('NFC').replace(/[\s\u200b]+/g, ' ').trim();

/** Two names with the same key are the same name: letter case, spaces and invisible joiners do not count. */
export const nameKey = (v: unknown) => tidyName(tidyName(v).normalize('NFKC').replace(/[\u200c\u200d]/g, '')).toLowerCase();

/** The words of a name. Accents are dropped from Latin letters only: in Hindi and Telugu the marks are the vowels. */
export const nameWords = (v: unknown) =>
  nameKey(v).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);

const stem = (w: string) => w.replace(/ies$/, 'y').replace(/(?<=..)e?s$/, '');

/** Letters to change, add, drop or swap to get from one word to the other. */
function distance(a: string[], b: string[]): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i && j ? 0 : i + j)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  }
  return d[a.length]![b.length]!;
}

function close(a: string, b: string): boolean {
  if (a === b) return true;
  if (/\p{N}/u.test(a + b)) return false; // Chicken 65 is not Chicken 66
  const [x, y] = [[...a], [...b]];
  const short = Math.min(x.length, y.length);
  return short >= 4 && Math.abs(x.length - y.length) <= 2 && distance(x, y) <= (short >= 8 ? 2 : 1);
}

/** Different names that may be one thing: "Starter" and "Starters", "Panner Tikka" and "Paneer Tikka". Only good for asking a person. */
export function alike(a: unknown, b: unknown): boolean {
  const [x, y] = [a, b].map((v) => nameWords(v).filter((w) => w !== 'and').map(stem)) as [string[], string[]];
  if (x.length === 0 || y.length === 0) return false;
  return x.join('') === y.join('') || (x.length === y.length && x.every((w, i) => close(w, y[i]!)));
}
