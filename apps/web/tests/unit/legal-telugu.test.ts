import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LegalLanguageNote } from '@/components/legal-language-note';
import { Translator } from '@/i18n/translate';
import customer from '@/i18n/te/customer.json';
import server from '@/i18n/te/server.json';
import shared from '@/i18n/te/shared.json';

const locale = vi.hoisted(() => ({ now: 'en' }));
vi.mock('@/i18n/provider', () => ({ useLocale: () => locale.now }));

const te = new Translator(shared, server, customer);
const PAGES = ['terms', 'privacy', 'refunds', 'partner-terms', 'pricing', 'cookies', 'delivery'];
/** One line per text of the page, in the given language. */
const lines = async (page: string, telugu: boolean) => {
  globalThis.__flavrlyI18n = telugu ? te : undefined;
  locale.now = telugu ? 'te' : 'en';
  const { default: Page } = await import(`../../src/app/(customer)/${page}/page.tsx`);
  const html = renderToStaticMarkup(createElement(Page));
  return html.replace(/<\/?(span|a)\b[^>]*>/g, '').split(/<[^>]+>/).map((s) => s.trim()).filter(Boolean);
};
afterEach(() => {
  globalThis.__flavrlyI18n = undefined;
  locale.now = 'en';
});

describe('legal pages in Telugu', () => {
  it.each(PAGES)('%s has every sentence, and the note on top', async (page) => {
    const telugu = await lines(page, true);
    // A line without a Telugu letter may only be a name, a date or a number: never an English sentence.
    const english = telugu.filter((l) => !/[\u0c00-\u0c7f]/.test(l) && /[a-z]{2,} [a-z]{2,}/.test(l));
    expect(english).toEqual([]);
    globalThis.__flavrlyI18n = te;
    locale.now = 'te';
    expect(telugu).toContain(renderToStaticMarkup(createElement(LegalLanguageNote)).split(/<[^>]+>/).join(''));
  });

  it.each(PAGES)('%s keeps every number of the English text', async (page) => {
    const numbers = (ls: string[]) => ls.flatMap((l) => l.replace(/&[#\w]+;/g, ' ').match(/\d[\d.,]*/g) ?? []).map((n) => n.replace(/[.,]+$/, '')).sort();
    expect(numbers(await lines(page, true))).toEqual(numbers(await lines(page, false)));
  });
});
