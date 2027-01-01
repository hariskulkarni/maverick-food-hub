'use client';
import { createContext, use, useContext } from 'react';
import { usePathname } from 'next/navigation';
import { LOCALES, LOCALE_COOKIE, areaOf, type Area, type Locale } from './locale';

const LocaleContext = createContext<Locale>('en');
export const useLocale = () => useContext(LocaleContext);

const loading = new Map<Area, Promise<void>>();
function dictionary(area: Area): Promise<void> {
  let p = loading.get(area);
  // Without its dictionary the page still works, in English.
  if (!p) loading.set(area, (p = import('./browser').then((b) => b.loadArea(area)).catch(() => {})));
  return p;
}

/** Holds the page (its server HTML stays visible) until the dictionary of its area is there. English never waits. */
export function LocaleProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  const area = areaOf(usePathname() ?? '/');
  if (locale !== 'en' && typeof window !== 'undefined') use(dictionary(area));
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

/** Shows the other language, in its own letters. */
export function LanguageSwitch({ className = '' }: { className?: string }) {
  const locale = useLocale();
  const other = LOCALES.find((l) => l.code !== locale)!;
  return (
    <button
      type="button"
      translate="no"
      lang={other.code}
      className={`inline-flex min-h-9 shrink-0 items-center rounded-md px-2 text-sm font-medium text-muted-foreground hover:text-foreground ${className}`}
      onClick={() => {
        const secure = window.location.protocol === 'https:' ? '; secure' : '';
        document.cookie = `${LOCALE_COOKIE}=${other.code}; path=/; max-age=31536000; samesite=lax${secure}`;
        // A full load: server text, client text and cached pages all change together.
        window.location.reload();
      }}
    >
      {other.name}
    </button>
  );
}
