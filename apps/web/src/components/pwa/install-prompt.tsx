'use client';
/**
 * Branded "Install Flavrly" PWA prompt.
 *
 * Two paths:
 *   - Android / Chromium: captures the `beforeinstallprompt` event, suppresses
 *     the browser's mini-infobar, and surfaces our own slim bar with an
 *     Install button that triggers the native prompt.
 *   - iOS Safari: never fires `beforeinstallprompt`, so we detect it and show
 *     "tap Share → Add to Home Screen" instructions instead.
 *
 * Self-hides when:
 *   - already running standalone (installed), or
 *   - the user dismissed it within the last ~14 days (localStorage flag), or
 *   - the customer is ordering: it would cover the cart bar and Place order.
 *
 * Placement avoids the fixed MobileBottomNav (~56px + safe-area) on mobile and
 * floats bottom-right on desktop. SSR-safe: all window/navigator/localStorage
 * access happens inside effects.
 */
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Download, Share, X } from 'lucide-react';
import { COOKIE_CHOICE_EVENT, hasCookieChoice } from '@/components/cookie-consent';
import { useCart } from '@/app/(customer)/cart-context';

/** Minimal type for the non-standard `beforeinstallprompt` event. */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_KEY = 'flavrly_pwa_dismissed';
const DISMISS_WINDOW_MS = 14 * 24 * 60 * 60 * 1000; // ~14 days

function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mql = window.matchMedia?.('(display-mode: standalone)').matches;
  // iOS exposes legacy `navigator.standalone`.
  const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return Boolean(mql) || iosStandalone;
}

function isIosSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const isIos = /iphone|ipad|ipod/i.test(ua) ||
    // iPadOS 13+ reports as Mac but is touch-capable.
    (/macintosh/i.test(ua) && typeof document !== 'undefined' && 'ontouchend' in document);
  if (!isIos) return false;
  // Exclude in-app browsers (Chrome/Firefox/etc. on iOS can't "Add to Home Screen").
  const isSafari = /safari/i.test(ua) && !/crios|fxios|edgios|opt\//i.test(ua);
  return isSafari;
}

function wasRecentlyDismissed(): boolean {
  try {
    const raw = window.localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts)) return false;
    return Date.now() - ts < DISMISS_WINDOW_MS;
  } catch {
    return false;
  }
}

/** Restaurant pages, the cart and checkout have their own button at the bottom; so has every page once the cart has a dish. */
export const isOrdering = (path: string, cartCount: number) => cartCount > 0 || /^\/(cart|checkout|r)(\/|$)/.test(path);

export function InstallPrompt() {
  const ordering = isOrdering(usePathname() ?? '/', useCart().count);
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIos, setShowIos] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  // Never on top of the cookie banner: wait until that choice is made.
  const [cookieDone, setCookieDone] = useState(false);
  useEffect(() => {
    setCookieDone(hasCookieChoice());
    const done = () => setCookieDone(true);
    window.addEventListener(COOKIE_CHOICE_EVENT, done);
    return () => window.removeEventListener(COOKIE_CHOICE_EVENT, done);
  }, []);

  useEffect(() => {
    // Bail entirely if installed or recently dismissed.
    if (isStandalone() || wasRecentlyDismissed()) return;

    // iOS Safari: no event to wait for — decide immediately.
    if (isIosSafari()) {
      setShowIos(true);
      return;
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault(); // suppress the browser's default mini-infobar
      setDeferred(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferred(null);
      setShowIos(false);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  function persistDismiss() {
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      /* storage unavailable (private mode / quota) — dismiss for this session only */
    }
    setDismissed(true);
  }

  async function onInstall() {
    if (!deferred) return;
    try {
      await deferred.prompt();
      await deferred.userChoice;
    } catch {
      /* user aborted or prompt unavailable */
    } finally {
      // Whatever the outcome, the event can only be used once — clear it.
      setDeferred(null);
    }
  }

  if (dismissed) return null;
  const visible = Boolean(deferred) || showIos;
  if (!visible || !cookieDone || ordering) return null;

  return (
    <div
      // Mobile: sit above the 56px bottom-nav + safe area. Desktop: bottom-right.
      className="fixed inset-x-0 z-50 md:inset-x-auto md:right-5 md:bottom-5"
      style={{ bottom: 'calc(56px + env(safe-area-inset-bottom, 0px))' }}
      role="dialog"
      aria-label="Install Flavrly app"
    >
      <div className="mx-auto max-w-md px-3 md:mx-0 md:max-w-sm md:px-0">
        <div className="reveal flex items-center gap-2 rounded-xl border border-primary/15 bg-background/95 py-1 pl-3 pr-1 text-sm shadow-lg backdrop-blur-md">
          <p className="min-w-0 flex-1">
            {showIos ? (
              // iOS Safari can't be triggered programmatically — guide the gesture.
              <>
                Install: tap <Share className="inline size-4 text-primary" aria-hidden="true" /> Share, then Add to Home Screen
              </>
            ) : (
              'Add Flavrly to your home screen'
            )}
          </p>
          {!showIos && (
            <button
              type="button"
              onClick={onInstall}
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 font-semibold text-primary-foreground tap-press"
            >
              <Download className="size-4" aria-hidden="true" />
              Install
            </button>
          )}
          <button
            type="button"
            onClick={persistDismiss}
            aria-label="Dismiss install prompt"
            className="grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground tap-press hover:bg-accent"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
