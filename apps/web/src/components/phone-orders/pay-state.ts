/** Which screen the customer sees on /pay, and how often it asks the server. Pure, so it can be tested. */
import type { PayView } from '@/lib/phone-order';

/** What happened on this device since the page last heard from the server. */
export type Local = 'idle' | 'returned' | 'declined' | 'window_failed';

export type Screen = 'pay' | 'confirming' | 'receipt' | 'updated' | 'closed';

export function screenFor(view: PayView, local: Local): Screen {
  switch (view.state) {
    case 'PAID': return 'receipt';
    case 'OPEN': return local === 'returned' ? 'confirming' : 'pay';
    // The bank has the money or may have it: never offer to pay a second time.
    case 'PAYING': return 'confirming';
    case 'CHANGED': return 'updated';
    default: return 'closed';
  }
}

/** Milliseconds to the next look, or null when nothing can change any more. */
export function pollDelay(view: PayView, local: Local, elapsedMs: number): number | null {
  const screen = screenFor(view, local);
  if (screen === 'confirming') return elapsedMs < 60_000 ? 3_000 : 10_000;
  if (screen === 'receipt') return ['DELIVERED', 'REFUNDED'].includes(view.tracking?.status ?? '') || view.tracking?.status.startsWith('CANCELLED') ? null : 15_000;
  // Late money can still turn a closed link into an order or a refund.
  return screen === 'closed' ? (view.refund === 'REFUND_SENT' || view.state === 'NOT_MINE' ? null : 30_000) : 15_000;
}

const KEY = 'pay-link';

/**
 * The link's token: from the address on first open, afterwards from this tab. It is taken out of the address at once,
 * because the payment window's script and anything else on the page can read the address.
 */
export function takeToken(): string | null {
  const fromUrl = new URLSearchParams(window.location.search).get('t');
  try {
    if (fromUrl) sessionStorage.setItem(KEY, fromUrl);
    // Without storage a reload would lose the token, so then the address keeps it.
    if (fromUrl) window.history.replaceState(window.history.state, '', window.location.pathname);
    return fromUrl ?? sessionStorage.getItem(KEY);
  } catch {
    return fromUrl;
  }
}
