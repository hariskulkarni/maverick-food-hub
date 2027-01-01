'use client';

import { useLocale } from '@/i18n/provider';

/** The legal pages stay in English (see scripts/i18n.ts): readers of another language are told so. */
export function LegalLanguageNote() {
  if (useLocale() === 'en') return null;
  return <p className="mt-4 rounded-lg border bg-muted/40 p-3 text-sm">This page is in English. The English text is the one that counts.</p>;
}
