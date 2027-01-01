'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Cookie, X } from 'lucide-react';

/**
 * CookieConsent — lightweight, self-contained consent banner.
 *
 * Flavrly currently sets only strictly-necessary cookies (auth session, cart,
 * CSRF) and loads NO third-party analytics/marketing scripts. This banner
 * captures the visitor's choice so that (a) we have a recorded consent signal
 * as required by India's DPDP Act, and (b) any future analytics/marketing
 * cookies can be gated on `hasConsent('analytics')`.
 *
 * Choice is stored in BOTH localStorage (for the client) and a 1-year cookie
 * named `flavrly_cookie_consent` (so the server can read it later if needed).
 * Values: 'all' (accepted non-essential) | 'essential' (declined non-essential).
 */
const KEY = 'flavrly_cookie_consent';
/** Fired once the visitor has chosen, so other prompts can wait their turn. */
export const COOKIE_CHOICE_EVENT = 'flavrly:cookie-choice';

export function hasCookieChoice(): boolean {
  try { return !!localStorage.getItem(KEY); } catch { return false; }
}

function persist(value: 'all' | 'essential') {
  try {
    localStorage.setItem(KEY, value);
    // 1-year, SameSite=Lax, path=/. Not HttpOnly on purpose — it's a UX signal,
    // not a secret.
    document.cookie = `${KEY}=${value}; Max-Age=${60 * 60 * 24 * 365}; Path=/; SameSite=Lax`;
  } catch {
    /* storage blocked (private mode) — banner simply reappears next visit */
  }
}

/** Read the stored analytics-consent decision anywhere in the app. */
export function hasAnalyticsConsent(): boolean {
  if (typeof document === 'undefined') return false;
  return document.cookie.split('; ').some((c) => c === `${KEY}=all`);
}

export function CookieConsent() {
  // Render nothing until we've checked storage on the client, so SSR and the
  // first client paint match (no hydration mismatch).
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!hasCookieChoice()) setShow(true);
  }, []);

  // While the banner is up, pad the page by its height so it never sits on top
  // of a primary action (e.g. the login form's submit button on a phone): the
  // user can always scroll the content clear of it.
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!show || !ref.current) return;
    const el = ref.current;
    const apply = () => {
      document.body.style.paddingBottom = `${el.offsetHeight}px`;
      // Bars fixed to the bottom (.cart-cta-bottom) move above it.
      document.documentElement.style.setProperty('--cookie-bar', `${el.offsetHeight}px`);
    };
    apply();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(apply) : null;
    ro?.observe(el);
    return () => { ro?.disconnect(); document.body.style.paddingBottom = ''; document.documentElement.style.removeProperty('--cookie-bar'); };
  }, [show]);

  if (!show) return null;

  function choose(value: 'all' | 'essential') {
    persist(value);
    setShow(false);
    window.dispatchEvent(new Event(COOKIE_CHOICE_EVENT));
  }

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Cookie consent"
      aria-live="polite"
      className="fixed inset-x-0 bottom-0 z-[60] px-2 pb-2 md:px-4 md:pb-4"
    >
      {/* Compact on phones (one short line + two small buttons); full copy from md up. */}
      <div className="mx-auto max-w-3xl rounded-xl md:rounded-2xl border bg-card/95 backdrop-blur shadow-lg p-3 md:p-5">
        <div className="flex items-start gap-3">
          <div className="hidden md:grid size-9 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary">
            <Cookie className="size-5" />
          </div>
          <div className="min-w-0 flex-1 max-md:flex max-md:items-center max-md:gap-2">
            <p className="flex-1 text-xs md:hidden text-muted-foreground">
              We use essential cookies.{' '}
              <Link href="/cookies" className="text-primary underline underline-offset-2">Policy</Link>
            </p>
            <p className="hidden md:block text-sm font-semibold">We use cookies</p>
            <p className="hidden md:block mt-1 text-[13px] leading-relaxed text-muted-foreground">
              We use strictly-necessary cookies to keep you signed in and remember your cart.
              We use no analytics or advertising cookies today. If you accept all, we may use optional
              ones later. See our{' '}
              <Link href="/cookies" className="text-primary underline underline-offset-2">Cookie Policy</Link>.
            </p>
            <div className="md:mt-3 flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => choose('all')}
                className="inline-flex min-h-11 items-center rounded-md bg-primary px-3 text-xs md:text-sm font-semibold text-primary-foreground hover:bg-primary/90"
              >
                Accept<span className="max-md:sr-only">&nbsp;all</span>
              </button>
              <button
                type="button"
                onClick={() => choose('essential')}
                className="inline-flex min-h-11 items-center rounded-md border bg-card px-3 text-xs md:text-sm font-medium hover:bg-accent"
              >
                Essential<span className="max-md:sr-only">&nbsp;only</span>
              </button>
            </div>
          </div>
          <button
            type="button"
            aria-label="Dismiss (essential cookies only)"
            onClick={() => choose('essential')}
            className="hidden md:inline-flex shrink-0 rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
