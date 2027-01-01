'use client';

import { useLocale } from '@/i18n/provider';

/** In another language the legal pages are a translation to help reading: only the English text counts. */
export function LegalLanguageNote() {
  if (useLocale() === 'en') return null;
  return <p className="mt-4 rounded-lg border bg-muted/40 p-3 text-sm">The English text is the one that counts. The Telugu text on this page is a translation to help you read it.</p>;
}
