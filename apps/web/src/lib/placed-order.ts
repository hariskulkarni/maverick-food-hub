/**
 * The order this tab just placed. Phones close a tab while the customer is in their UPI app and load it again
 * afterwards, and Back can lead here too: checkout then finds an empty cart, and this tells it where the order is.
 */
const KEY = 'flavrly_placed_order';
// As long as an unpaid order waits. Later the empty cart is simply an empty cart.
const KEEP_MS = 30 * 60_000;

export function rememberPlacedOrder(customerId: string, href: string): void {
  // Storage may be blocked; the order is safe on the server either way.
  try { window.sessionStorage.setItem(KEY, JSON.stringify({ customerId, href, at: Date.now() })); } catch {}
}

/** The page of the order this customer placed in this tab, or null. */
export function placedOrderHref(customerId: string): string | null {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null');
    return saved?.customerId === customerId && Date.now() - saved.at < KEEP_MS ? saved.href : null;
  } catch {
    return null;
  }
}

export function forgetPlacedOrder(): void {
  try { window.sessionStorage.removeItem(KEY); } catch {}
}
