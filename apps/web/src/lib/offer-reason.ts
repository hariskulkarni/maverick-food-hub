/**
 * Make a server-side eligibility reason human-readable. The resolver returns
 * messages like "cart subtotal must be at least ₹500" — those are fine to
 * surface as-is. We rewrite a few jargony ones and also detect close-but-
 * not-quite cases so we can show "Add ₹X more to unlock".
 */
export function humanizeReason(reason: string): { msg: string; isUpsell: boolean } {
  // Resolver pattern: "cart subtotal must be at least ₹500"
  const minMatch = reason.match(/at least ₹(\d+(?:\.\d+)?)/);
  if (minMatch) {
    return { msg: `Add more items to reach ₹${minMatch[1]}`, isUpsell: true };
  }
  // Resolver pattern: "add ₹150 more to qualify"
  if (/add ₹\d+/i.test(reason)) {
    return { msg: reason.charAt(0).toUpperCase() + reason.slice(1), isUpsell: true };
  }
  if (/per-customer limit/i.test(reason)) return { msg: "You've already used this offer", isUpsell: false };
  if (/usage limit/i.test(reason)) return { msg: 'This offer has been fully claimed', isUpsell: false };
  if (/expired/i.test(reason)) return { msg: 'Offer expired', isUpsell: false };
  if (/not started/i.test(reason)) return { msg: 'Offer not active yet', isUpsell: false };
  if (/different restaurant|different branch/i.test(reason)) return { msg: 'Not valid here', isUpsell: false };
  if (/first-order/i.test(reason)) return { msg: 'For first-time customers only', isUpsell: false };
  // The first letter only: most reasons start in lower case.
  return { msg: reason.charAt(0).toUpperCase() + reason.slice(1), isUpsell: false };
}
