'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { apiErrorMessage } from '@/lib/checkout-helpers';
import { launchPayment } from '@/lib/launch-payment';

/**
 * "Pay now" for an order that is still unpaid: opens a session and the gateway checkout. Resolves to the
 * page to show next, or null when nothing opened or the browser is already leaving for the gateway.
 */
export function usePayNow(orderId: string, merchantName: string) {
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false); // blocks a second tap that lands before the button re-renders disabled

  const release = useCallback(() => {
    inFlight.current = false;
    setBusy(false);
  }, []);

  // Back from a gateway redirect can restore this page with the button still disabled.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) release();
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, [release]);

  const payNow = useCallback(async (): Promise<string | null> => {
    if (inFlight.current) return null;
    inFlight.current = true;
    setBusy(true);
    let leaving = false;
    try {
      const r = await fetch(`/api/orders/${orderId}/pay`, { method: 'POST' });
      if (!r.ok) {
        toast.error(apiErrorMessage(await r.text().catch(() => ''), 'Could not start the payment. Please try again.'));
        // 409: paid, cancelled or otherwise no longer payable, so show the order as it is now.
        return r.status === 409 ? `/orders/${orderId}` : null;
      }
      const next = await launchPayment(orderId, (await r.json()).payment, { merchantName });
      if (next.kind === 'redirected') {
        leaving = true;
        return null;
      }
      if (next.notice) toast[next.notice.tone](next.notice.text);
      return next.href;
    } catch {
      toast.error('Could not start the payment. Please try again.');
      return null;
    } finally {
      if (!leaving) release();
    }
  }, [orderId, merchantName, release]);

  return { busy, payNow };
}
