/** Windows-1252 characters that stand for the bytes 0x80-0x9F. */
const CP1252 = '\u20AC\u0081\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u008D\u017D\u008F\u0090\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u009D\u017E\u0178';

/** "sautÃ©ed" back to "sautéed": UTF-8 text that was once read as Windows-1252. Anything else is left alone. */
function repairRun(run: string): string {
  const bytes: number[] = [];
  for (const ch of run) {
    const code = ch.codePointAt(0)!;
    const i = CP1252.indexOf(ch);
    if (i >= 0) bytes.push(0x80 + i);
    else if (code <= 0xff) bytes.push(code);
    else return run;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
  } catch {
    return run;
  }
}

const PLACEHOLDER = /^((demo|sample|test|dummy|placeholder)\s+(description|text|tagline)|description|lorem ipsum\b.*)[.!]?$/is;

/** Restaurant-entered text, safe to show: wrong encoding repaired, placeholder text dropped (null). */
export function cleanText(text: string | null | undefined): string | null {
  const t = (text ?? '').replace(/[^\x00-\x7f]+/g, repairRun).replace(/\uFFFD/g, '').trim();
  return !t || PLACEHOLDER.test(t) ? null : t;
}

/** A row with its name, description and tagline cleaned. A name is never dropped. */
export function cleanRow<T extends object>(row: T): T {
  const r = row as { name?: string | null; description?: string | null; tagline?: string | null };
  return {
    ...row,
    ...(r.name != null && { name: cleanText(r.name) ?? r.name }),
    ...(r.description != null && { description: cleanText(r.description) }),
    ...(r.tagline != null && { tagline: cleanText(r.tagline) })
  };
}
