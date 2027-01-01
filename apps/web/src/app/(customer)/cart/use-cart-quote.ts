'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiErrorMessage } from '@/lib/checkout-helpers';
import { COUPON_KEY, type CartLine } from '../cart-context';

export interface ListedOffer {
  offer: { id: string; name: string; type: string; code?: string | null };
  result: { eligible: true; amountOff: number } | { eligible: false; reason: string };
}

/** What /api/checkout/quote answers: the same calculation that checkout shows and the order charges. */
export interface CartQuote {
  subtotal: number;
  discountAmount: number;
  signupBonusApplied: number;
  offerBreakdown: { id: string; name: string; amountOff: number }[];
  autoCoupon: string | null;
  code: { code: string; name: string | null; applied: boolean; offerId: string | null; amountOff: number; freeDelivery: boolean; message: string | null } | null;
  unitPrices: number[];
  offerList?: ListedOffer[];
  signedIn: boolean;
}

export function useCartQuote(branchId: string | null, lines: CartLine[]) {
  const [code, setCodeState] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [answer, setAnswer] = useState<{ key: string; quote: CartQuote | null; error: string | null } | null>(null);

  useEffect(() => {
    try { setCodeState(window.localStorage.getItem(COUPON_KEY)); } catch {}
    setReady(true);
  }, []);

  const setCode = useCallback((next: string | null) => {
    const value = next?.trim().toUpperCase() || null;
    setCodeState(value);
    try {
      if (value) window.localStorage.setItem(COUPON_KEY, value);
      else window.localStorage.removeItem(COUPON_KEY);
    } catch {}
  }, []);

  const key = JSON.stringify({
    branchId,
    items: lines.map((l) => ({
      menuItemId: l.kind === 'item' ? l.refId : undefined,
      comboId: l.kind === 'combo' ? l.refId : undefined,
      quantity: l.quantity,
      selectedVariantId: l.selectedVariantId ?? undefined,
      selectedModifierOptionIds: l.selectedModifierOptionIds ?? undefined
    })),
    couponCode: code ?? undefined,
    autoCoupon: true,
    listOffers: true
  });

  useEffect(() => {
    if (!ready || !branchId || lines.length === 0) return;
    let cancelled = false;
    const failed = (error: string) => { if (!cancelled) setAnswer({ key, quote: null, error }); };
    const timer = setTimeout(async () => {
      try {
        const r = await fetch('/api/checkout/quote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: key });
        if (!r.ok) return failed(apiErrorMessage(await r.text().catch(() => ''), 'We could not price your cart. Please review it.'));
        const quote = await r.json();
        if (!cancelled) setAnswer({ key, quote, error: null });
      } catch {
        failed('We could not price your cart. Check your connection and try again.');
      }
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [key, ready]); // eslint-disable-line react-hooks/exhaustive-deps -- `key` holds the lines and the branch

  /** `loading`: the quote is still the one of the cart before the last change. */
  return { code, setCode, quote: answer?.quote ?? null, error: answer?.error ?? null, loading: answer?.key !== key };
}
