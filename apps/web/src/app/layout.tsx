import { PageSlot } from '@/components/page-slot';
import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { cookies } from 'next/headers';
import { Toaster } from 'sonner';
import '@/styles/globals.css';
import { brand } from '@/lib/brand';
import { BuiltCredit } from '@/components/built-credit';
import { BugReportButton } from '@/components/bug-report/button';
import { LOCALE_COOKIE, asLocale } from '@/i18n/locale';
import { LocaleProvider } from '@/i18n/provider';
import { ClientErrorReporter } from '@/components/observability/client-error-reporter';
import { TestModeNotice } from '@/components/test-mode';
import { showTestBanner } from '@/server/payments/mode';

// One friendly geometric-sans family across the whole product (body + headings),
// mirroring Swiggy's single-typeface look. `--font-display` is bound to the same
// family in globals.css (headings just use heavier weights).
// Plus Jakarta Sans (SIL Open Font License 1.1). Kept here because a build that asks Google Fonts fails
// whenever Google answers with a link that has no file ending. The second file holds letters such as the rupee sign.
const latin = localFont({ src: './fonts/plus-jakarta-sans-latin.woff2', weight: '400 800', variable: '--font-latin', display: 'swap' });
const latinExt = localFont({
  src: './fonts/plus-jakarta-sans-latin-ext.woff2',
  weight: '400 800',
  variable: '--font-latin-ext',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [{ prop: 'unicode-range', value: 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF' }],
});

export const metadata: Metadata = {
  metadataBase: new URL('https://flavrly.in'),
  title: { default: brand.name, template: `%s · ${brand.name}` },
  description: brand.tagline,
  keywords: [
    'food delivery',
    'order food online',
    'Guntur restaurants',
    'Guntur food delivery',
    'Andhra Pradesh food delivery',
    brand.name,
    'restaurants near me'
  ],
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: brand.name, statusBarStyle: 'default' },
  icons: { icon: '/icon.svg', apple: '/icon-180.png' },
  // No title or description here or under twitter: Next then uses those of the page being shared.
  openGraph: {
    type: 'website',
    siteName: brand.name,
    url: 'https://flavrly.in',
    locale: 'en_IN'
  },
  twitter: {
    card: 'summary_large_image'
  }
};

export const viewport: Viewport = {
  themeColor: '#f23e5c',
  width: 'device-width',
  initialScale: 1,
  // viewport-fit=cover lets us read iOS env(safe-area-inset-*) so the bottom
  // nav + sticky cart bar + place-order CTA can clear the home indicator on
  // notched devices. Pair with the `.safe-bottom` / `.safe-top` utilities in
  // globals.css.
  viewportFit: 'cover'
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The cookie already makes every page dynamic, so no stored page can show the other payment mode.
  const locale = asLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const testMode = await showTestBanner();
  return (
    // ULTIMATE width safety net:
    //   • html: overflow-x-hidden — any descendant that escapes its bounds
    //     can never cause the document to gain a horizontal scrollbar.
    //   • body: max-w-[100vw] overflow-x-hidden — same clamp at the body
    //     level. Belt-and-braces against iOS Safari where html-level clip
    //     alone doesn't always take effect.
    // This applies to every route in the app (customer, admin, platform,
    // kitchen) so no future page can regress.
    <html lang={locale} className={`${latin.variable} ${latinExt.variable} overflow-x-hidden`}>
      <body className="min-h-dvh max-w-[100vw] overflow-x-hidden antialiased flex flex-col">
        <LocaleProvider locale={locale}>
          <TestModeNotice on={testMode} />
          {/*
            {children} fills the flex column; BuiltCredit sits at the absolute
            bottom of every page (after each layout's own footer if any). It is
            hardcoded — NOT editable in the Discovery CMS Footer panel — so the
            attribution stays put even after a super-admin saves new legal text.
            See @/components/built-credit for layout-clearance notes (mobile
            bottom nav, iOS safe-area).
          */}
          <div className="flex-1 w-full">
            <PageSlot>{children}</PageSlot>
          </div>
          <BuiltCredit />
          <Toaster position="top-right" richColors closeButton />
          <ClientErrorReporter />
          <BugReportButton />
        </LocaleProvider>
      </body>
    </html>
  );
}
