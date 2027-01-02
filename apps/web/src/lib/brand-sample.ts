/** The demo data of prisma/seed-brand-mavericks.ts, as it may still be stored: never shown to customers. */
/** Invented numbers from the sample data: they can belong to a stranger. */
const SAMPLE_PHONES = ['9900112233', '8001234567', '8009999500'];

/** An address on a domain that exists only in examples (RFC 2606) reaches nobody. */
export const realEmail = (v?: string | null): string | null =>
  v && !/(\.|@)(example(\.(com|net|org))?|test|invalid|localhost)$/i.test(v.trim()) ? v.trim() : null;

export const realPhone = (v?: string | null): string | null =>
  v?.trim() && !SAMPLE_PHONES.includes(v.replace(/\D/g, '').slice(-10)) ? v.trim() : null;

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const COUNTED = new RegExp(`\\b(${NUMBERS.slice(2).join('|')}|\\d+)((?: distinct| different)? (?:kitchens|restaurants|restaurant concepts))\\b`, 'gi');

/** "Seven kitchens" says how many restaurants the group really has. Below two such a sentence makes no sense: no text. */
export function withRealCount(text: string | null | undefined, count: number): string | null {
  if (!text) return null;
  if (count < 2 && text.search(COUNTED) >= 0) return null;
  return text.replace(COUNTED, (_, n: string, rest: string) => {
    const word = NUMBERS[count] ?? String(count);
    return (/^[A-Z]/.test(n) ? word[0]!.toUpperCase() + word.slice(1) : word) + rest;
  });
}
