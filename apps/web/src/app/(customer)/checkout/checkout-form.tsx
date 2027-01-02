'use client';
import { istInputValue, istInputToDate } from '@/lib/ist';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { COUPON_KEY, useCart } from '../cart-context';
import { toast } from 'sonner';
import { Wallet, Sparkles, Bike, ShoppingBag, MapPin, CalendarClock, Gift, Banknote, Loader2, Lock, Smartphone } from 'lucide-react';
import { TestNote } from '@/components/test-mode';
import { launchPayment } from '@/lib/launch-payment';
import { placedOrderHref, rememberPlacedOrder } from '@/lib/placed-order';
import { loadRazorpay } from '@/lib/razorpay-checkout';
import { apiErrorMessage, checkoutAttempt, exactMoney, lostReplyMessage, MAX_SCHEDULE_DAYS, PICKUP_PREPAID, submitMethod, TOO_FAR_AHEAD, tooFarAhead, WALLET_MAX_PER_ORDER, type CheckoutAttempt } from '@/lib/checkout-helpers';
import { LOYALTY_MAX_REDEEM_PER_ORDER } from '@/lib/loyalty';

interface Addr { id: string; label: string; line1: string; line2?: string | null; city: string; postalCode: string; isDefault?: boolean; }

// Dine-in / reservation redemption happens at the restaurant's POS, not on the
// web checkout — so the customer checkout only offers Delivery and Pickup.
// (Table reservations + deposit collection still live in the separate
// /r/[slug]/reserve flow.)
type FulfillmentType = 'DELIVERY' | 'PICKUP';

/**
 * The online rail this restaurant is on, resolved server-side. `null` means no
 * gateway credentials are configured. The online option renders only when
 * `onlineAvailable` (a gateway, or the dev/demo mock) — never an option that
 * cannot complete.
 */
type Gateway = 'RAZORPAY' | 'PHONEPE' | null;

/** What the online option is called, per gateway. */
const GATEWAY_LABEL: Record<'RAZORPAY' | 'PHONEPE', { name: string; methods: string }> = {
  PHONEPE: { name: 'PhonePe', methods: 'UPI, cards and netbanking' },
  RAZORPAY: { name: 'Razorpay', methods: 'UPI, cards, netbanking and wallets' }
};

interface FulfillmentCtx {
  restaurantSlug: string;
  branchName: string;
  branchAddress: string;
  scheduledOrdersEnabled: boolean;
  selfPickupEnabled: boolean;
  dineInEnabled: boolean;
  reservationDiscountPct: number;
}

export function CheckoutForm({ branchId, customerId, addresses, walletBalance, loyaltyPoints, fulfillment, gateway = null, youpiEnabled = false, onlineAvailable = gateway !== null, merchantName = 'Flavrly', initialNotes = '', notTakingOrders = null, closedLabel = null, testMode = false }: {
  branchId: string;
  customerId: string;
  addresses: Addr[];
  walletBalance: number;
  loyaltyPoints: number;
  fulfillment: FulfillmentCtx;
  gateway?: Gateway;
  /** Server-computed: restaurant has Flavrly PG (experimental) APPROVED. */
  youpiEnabled?: boolean;
  /** Server-computed: an online checkout can actually complete (gateway configured, or dev/demo mock). */
  onlineAvailable?: boolean;
  /** Shown in the Razorpay checkout window. */
  merchantName?: string;
  /** Kitchen note typed in the cart. */
  initialNotes?: string;
  /** Why the restaurant takes no order at all now (paused), or null. */
  notTakingOrders?: string | null;
  /** Set while the restaurant is outside its opening hours, e.g. "Closed — opens Monday 11:00 AM". */
  closedLabel?: string | null;
  /** The payment mode this page was drawn with. An order sent in the other mode is refused. */
  testMode?: boolean;
}) {
  const { lines, clear, hydrated } = useCart();
  const router = useRouter();
  const [addressId, setAddressId] = useState<string>(addresses.find((a) => a.isDefault)?.id ?? addresses[0]?.id ?? '');
  const [coupon, setCoupon] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
  /** The customer took the automatic coupon off. */
  const [autoDeclined, setAutoDeclined] = useState(false);
  const [walletOn, setWalletOn] = useState(false);
  const [loyaltyOn, setLoyaltyOn] = useState(false);
  // A test order spends no real balance.
  const walletApply = walletOn && !testMode;
  const loyaltyApply = loyaltyOn && !testMode;
  // The online choice submits the tenant's actual gateway as the PaymentMethod,
  // so Order.paymentMethod records which rail was used. RAZORPAY labels the
  // dev/demo mock when no gateway is configured (only offered when onlineAvailable).
  const onlineMethod: 'RAZORPAY' | 'PHONEPE' = gateway ?? 'RAZORPAY';
  const [paymentMethod, setPaymentMethod] = useState<'RAZORPAY' | 'PHONEPE' | 'COD'>(onlineAvailable ? onlineMethod : 'COD');
  // Flavrly PG rides the online PaymentMethod; `paymentRail` tells the server to use it.
  const [youpiSelected, setYoupiSelected] = useState(false);
  const [notes, setNotes] = useState(initialNotes);
  const [pricing, setPricing] = useState<any>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  /** The total shown belongs to the choices before the last change. */
  const [quoting, setQuoting] = useState(true);
  /** Counted up to ask for the price again. */
  const [priceRound, setPriceRound] = useState(0);
  const [busy, setBusy] = useState(false);
  // Duplicate-click guard: a ref blocks a second click that lands before React
  // re-renders the disabled button, and stays set while the browser redirects to
  // the gateway so a second order/session is never started.
  const submitting = useRef(false);
  const attempt = useRef<CheckoutAttempt | null>(null);
  // Status page of the online order just placed. Also replaces the form, whose
  // cart is already empty, while the payment window is open over it.
  const [placedStatusHref, setPlacedStatusHref] = useState<string | null>(null);
  useEffect(() => {
    // Back button from the gateway can restore this page from bfcache. The order
    // already exists, so send the customer to its status page instead of
    // re-enabling "Place order" (which would create a second order).
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      if (placedStatusHref) router.replace(placedStatusHref);
      else {
        submitting.current = false;
        setBusy(false);
      }
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, [router, placedStatusHref]);

  // Razorpay's window takes its own step back in the history when it closes, and that cancels a move to another page.
  const leavingTo = useRef<string | null>(null);
  const leave = (href: string) => {
    leavingTo.current = href;
    router.replace(href);
  };
  useEffect(() => {
    const onBack = () => setTimeout(() => {
      if (leavingTo.current && window.location.pathname === '/checkout') router.replace(leavingTo.current);
    });
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, [router]);

  // The tab was loaded again during the payment, or Back led here: the order exists, so go to it.
  const placedBefore = hydrated && !lines.length && !placedStatusHref ? placedOrderHref(customerId) : null;
  useEffect(() => {
    // While an order is being placed, placeOrder leads on.
    if (placedBefore && !submitting.current) router.replace(placedBefore);
  }, [router, placedBefore]);

  // Carry a coupon applied in the cart through to checkout so its discount is
  // reflected in the real order total (the cart stashes it in localStorage).
  useEffect(() => {
    try {
      const carried = window.localStorage.getItem(COUPON_KEY);
      if (carried) {
        setCoupon(carried);
        setAppliedCoupon(carried);
      }
    } catch {}
  }, []);

  // Freebie/gift nudge — driven off the cart subtotal. `qualifying` is the
  // gift the cart has already earned; `nextThreshold` is the "spend ₹X more"
  // teaser toward the next tier. Both null when freebies are off / unavailable.
  const [freebie, setFreebie] = useState<{
    qualifying: { itemName: string } | null;
    nextThreshold: { itemName: string; amountAway: number } | null;
  } | null>(null);

  // ── Fulfillment + scheduling state ─────────────────────────────────────────
  const [fulfillmentType, setFulfillmentType] = useState<FulfillmentType>('DELIVERY');
  const isDelivery = fulfillmentType === 'DELIVERY';
  const isPickup = fulfillmentType === 'PICKUP';
  // Pickup is never paid in cash. A cash choice made for delivery comes back if they switch back.
  const payingOnline = isPickup || paymentMethod !== 'COD';
  const useYoupi = youpiEnabled && (youpiSelected || (isPickup && !onlineAvailable));
  const canPayOnline = onlineAvailable || youpiEnabled;

  // Scheduled ordering. When "later", scheduledAt holds a datetime-local string.
  const [schedule, setSchedule] = useState<'now' | 'later'>(closedLabel && fulfillment.scheduledOrdersEnabled ? 'later' : 'now');
  const [scheduledAt, setScheduledAt] = useState<string>('');
  const slot = fulfillment.scheduledOrdersEnabled && schedule === 'later' && scheduledAt ? istInputToDate(scheduledAt) : null;
  const slotIso = slot && !Number.isNaN(slot.getTime()) ? slot.toISOString() : undefined;

  // Why this order cannot be placed as it stands. The server checks the same again.
  const blocked = notTakingOrders ?? (closedLabel && schedule === 'now'
    ? `${closedLabel}. ${fulfillment.scheduledOrdersEnabled ? 'Choose “Schedule for later” to pre-order.' : 'You can order when the restaurant opens.'}`
    : null)
    ?? (isPickup && !canPayOnline && pricing?.total > 0 ? 'Pickup orders are paid online, and this restaurant cannot take online payments right now. Please choose delivery.' : null);
  // Keeps the kitchen note through the address detour.
  const backHere = encodeURIComponent(`/checkout?${new URLSearchParams({ branchId, ...(notes ? { notes } : {}) })}`);
  const setPinHref = `/profile/addresses?edit=${encodeURIComponent(addressId)}&next=${backHere}`;
  const newAddressHref = `/profile/addresses/new?next=${backHere}`;

  // Opened without a restaurant in the address, or with another one: the cart decides.
  const cartBranchId = lines.find((l) => l.branchId)?.branchId;
  const otherBranch = !!cartBranchId && cartBranchId !== branchId;
  useEffect(() => {
    if (!otherBranch) return;
    const params = new URLSearchParams(window.location.search);
    params.set('branchId', cartBranchId!);
    router.replace(`/checkout?${params}`);
  }, [otherBranch, cartBranchId, router]);

  // Recalculate pricing whenever inputs change
  useEffect(() => {
    if (lines.length === 0 || otherBranch) return;
    let cancelled = false;
    setQuoting(true);
    (async () => {
      const r = await fetch('/api/checkout/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branchId,
          // Pickup + dine-in carry no delivery address → no delivery fee in the quote.
          addressId: isDelivery ? (addressId || undefined) : undefined,
          // Lets the quote zero the packaging fee for dine-in so the preview total
          // matches the order total computed server-side.
          fulfillmentType,
          // P1-6: carry variant/modifier selections so the preview prices exactly like the order.
          items: lines.map((l) => ({
            menuItemId: l.kind === 'item' ? l.refId : undefined,
            comboId: l.kind === 'combo' ? l.refId : undefined,
            quantity: l.quantity,
            selectedVariantId: l.selectedVariantId ?? undefined,
            selectedModifierOptionIds: l.selectedModifierOptionIds ?? undefined
          })),
          // A dish served only in the morning can be ordered for the morning.
          scheduledFor: slotIso,
          couponCode: appliedCoupon || undefined,
          autoCoupon: !autoDeclined,
          walletApply: walletApply ? Math.min(walletBalance, WALLET_MAX_PER_ORDER) : 0,
          loyaltyApply: loyaltyApply ? Math.min(loyaltyPoints, LOYALTY_MAX_REDEEM_PER_ORDER) : 0
        })
      });
      if (!r.ok) {
        // Never render an error body as a ₹0 quote: block "Place order" and say why.
        const msg = apiErrorMessage(await r.text().catch(() => ''), 'We could not price your cart. Please review it.');
        if (!cancelled) { setPricing(null); setQuoteError(msg); }
        return;
      }
      const j = await r.json();
      if (!cancelled) { setPricing(j); setQuoteError(null); }
    })().catch(() => {
      if (!cancelled) { setPricing(null); setQuoteError('We could not price your cart. Check your connection and try again.'); }
    }).finally(() => { if (!cancelled) setQuoting(false); });
    return () => { cancelled = true; };
  }, [priceRound, otherBranch, lines, addressId, appliedCoupon, autoDeclined, walletApply, loyaltyApply, branchId, walletBalance, loyaltyPoints, isDelivery, fulfillmentType, slotIso, testMode]);

  // Re-check the qualifying freebie whenever the subtotal changes. Public
  // endpoint, resolved by restaurant slug — reuses the core selection engine.
  const subtotal = pricing?.subtotal;
  // Server-computed serviceability (same resolution as order placement).
  const zoneBlock: { reason: string; message: string; minOrderPaise?: number } | null = pricing?.zoneBlock ?? null;
  useEffect(() => {
    if (typeof subtotal !== 'number' || subtotal <= 0) { setFreebie(null); return; }
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(`/api/r/${fulfillment.restaurantSlug}/freebies?subtotal=${subtotal}&branchId=${encodeURIComponent(branchId)}`, { cache: 'no-store' });
        const j = await r.json();
        if (!cancelled) {
          setFreebie(j.allowFreebies ? { qualifying: j.qualifying, nextThreshold: j.nextThreshold } : null);
        }
      } catch {
        if (!cancelled) setFreebie(null);
      }
    })();
    return () => { cancelled = true; };
  }, [subtotal, fulfillment.restaurantSlug, branchId]);

  if (placedStatusHref) {
    return (
      <Card className="mx-auto max-w-md">
        <CardContent className="p-8 text-center" role="status">
          <Loader2 aria-hidden className="mx-auto size-10 animate-spin text-primary motion-reduce:animate-none" />
          <h2 className="display mt-4 text-xl font-semibold">Your order is saved</h2>
          <p className="mt-2 text-sm text-muted-foreground">Finish the payment in the secure window. We send your order to the restaurant as soon as it’s confirmed.</p>
        </CardContent>
      </Card>
    );
  }

  if (!hydrated || otherBranch || placedBefore) return <div aria-busy="true" />;
  if (lines.length === 0) {
    return <div>Your cart is empty. <Link className="text-primary underline" href="/menu">Browse menu</Link> · <Link className="text-primary underline" href="/orders">My orders</Link></div>;
  }

  async function applyCoupon() {
    const code = coupon.trim().toUpperCase() || null;
    setAppliedCoupon(code);
    // The cart shows the same code.
    try {
      if (code) window.localStorage.setItem(COUPON_KEY, code);
      else window.localStorage.removeItem(COUPON_KEY);
    } catch {}
  }

  async function placeOrder() {
    if (blocked) return toast.error(blocked);
    if (isDelivery && !addressId) return toast.error('Pick a delivery address');
    if (isDelivery && zoneBlock) return toast.error(zoneBlock.message);

    // Resolve the scheduled slot (if any). Validate it's in the future before
    // we ship it to the server (the server re-checks against operating hours).
    let scheduledForIso: string | null = null;
    if (fulfillment.scheduledOrdersEnabled && schedule === 'later') {
      if (!scheduledAt) return toast.error('Pick a date and time for your scheduled order');
      const when = istInputToDate(scheduledAt);
      if (Number.isNaN(when.getTime())) return toast.error('That scheduled time is invalid');
      if (when.getTime() <= Date.now()) return toast.error('Scheduled time must be in the future');
      if (tooFarAhead(when)) return toast.error(TOO_FAR_AHEAD);
      scheduledForIso = when.toISOString();
    }

    // P0-1: a fully covered (₹0) order is settled by WALLET; never send it to a gateway.
    const method = submitMethod(payingOnline ? onlineMethod : 'COD', pricing?.total);
    const goesOnline = method === 'RAZORPAY' || method === 'PHONEPE';
    const viaYoupi = useYoupi && goesOnline;
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    let leaving = false;
    let placedOrderId: string | null = null;
    // Fetch checkout.js while the order is being placed, so the window opens sooner.
    if (gateway === 'RAZORPAY' && goesOnline && !viaYoupi) void loadRazorpay();
    try {
      const order = {
        branchId,
        // Address only travels with a delivery order.
        addressId: isDelivery ? addressId : undefined,
        items: lines.map((l) => ({
          menuItemId: l.kind === 'item' ? l.refId : undefined,
          comboId: l.kind === 'combo' ? l.refId : undefined,
          quantity: l.quantity,
          notes: l.notes,
          // Variant + modifier selections — the server re-prices from these.
          selectedVariantId: l.selectedVariantId ?? undefined,
          selectedModifierOptionIds: l.selectedModifierOptionIds ?? undefined
        })),
        // Only a code that the price on this page includes, typed or automatic.
        couponCode: pricing?.code?.applied ? pricing.code.code : undefined,
        paymentMethod: method,
        paymentRail: viaYoupi ? 'youpi' : undefined,
        customerNotes: notes,
        walletApply: walletApply ? Math.min(walletBalance, WALLET_MAX_PER_ORDER) : 0,
        loyaltyApply: loyaltyApply ? Math.min(loyaltyPoints, LOYALTY_MAX_REDEEM_PER_ORDER) : 0,
        fulfillmentType,
        scheduledFor: scheduledForIso
      };
      // Kept for the tab, so a reload after a lost answer still finds the order. Storage may be blocked.
      try { attempt.current ??= JSON.parse(window.sessionStorage.getItem('flavrly_checkout_attempt') ?? 'null'); } catch {}
      attempt.current = checkoutAttempt(attempt.current, JSON.stringify(order));
      try { window.sessionStorage.setItem('flavrly_checkout_attempt', JSON.stringify(attempt.current)); } catch {}
      const message = lostReplyMessage(attempt.current);
      const lost = () => { throw new Error(message); };
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The total shown goes along, so the server never charges another one unseen.
        body: JSON.stringify({ ...order, clientRequestId: attempt.current.id, expectedTotal: pricing?.total, testMode })
      }).catch(lost);
      if (res.status === 403) {
        // No verified mobile yet → the phone step, then back to checkout.
        const gate = await res.clone().json().catch(() => null);
        if (gate?.code === 'PHONE_VERIFICATION_REQUIRED' && typeof gate.redirectTo === 'string') {
          leaving = true;
          window.location.href = gate.redirectTo;
          return;
        }
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        if (text.includes('"TOTAL_CHANGED"')) setPriceRound((n) => n + 1);
        // P2-17: show the reason, never the raw JSON body.
        throw new Error(apiErrorMessage(text, 'Failed to place order'));
      }
      const data = await res.json().catch(lost);
      // The order exists now: whatever happens next, this form must not submit again.
      leaving = true;
      placedOrderId = data.orderId;
      attempt.current = null;
      try { window.sessionStorage.removeItem('flavrly_checkout_attempt'); } catch {}
      const statusHref = goesOnline && data.payment
        ? `/checkout/payment-status?orderId=${encodeURIComponent(data.orderId)}${data.payment.providerName === 'youpi' ? '&provider=youpi' : ''}`
        : null;
      // Before the cart is emptied: from here on this page has nothing else to go by.
      rememberPlacedOrder(customerId, statusHref ?? `/orders/${data.orderId}`);
      setPlacedStatusHref(statusHref);
      clear();
      try { window.localStorage.removeItem(COUPON_KEY); } catch {}
      // Surface the pickup handover code immediately on a successful pickup order.
      if (data.fulfillmentType === 'PICKUP' && data.pickupCode) {
        toast.success(`Order placed! Your pickup code is ${data.pickupCode}`);
      }
      if (!goesOnline) {
        if (data.fulfillmentType !== 'PICKUP') toast.success('Order placed! Track it now.');
        leave(`/orders/${data.orderId}`);
        return;
      }

      // ── Online payment ────────────────────────────────────────────────────
      // The order waits in PAYMENT_PENDING (not yet sent to the kitchen) until the
      // gateway capture is verified server-side.
      const payment = data.payment;

      // The order committed but the gateway was unreachable. Send the customer
      // to tracking, where "Pay now" mints a fresh session.
      if (!payment) {
        // No reason given: an earlier press already placed this order and nothing is left to pay.
        if (data.paymentError) toast.error(`${data.paymentError} You can pay from your order page.`);
        leave(`/orders/${data.orderId}`);
        return;
      }

      const next = await launchPayment(data.orderId, payment, { merchantName });
      if (next.kind === 'redirected') return;
      if (next.notice) toast[next.notice.tone](next.notice.text);
      leave(next.href);
    } catch (e) {
      toast.error((e as Error).message, { duration: 10_000 });
      if (placedOrderId) leave(`/orders/${placedOrderId}`);
    } finally {
      // Stay disabled while navigating away.
      if (!leaving) {
        submitting.current = false;
        setBusy(false);
      }
    }
  }

  // Pickup is the only non-delivery option offered on the web checkout (dine-in
  // is handled at the restaurant POS), so the chooser appears only when pickup
  // is enabled.
  const showFulfillmentChooser = fulfillment.selfPickupEnabled;

  return (
    <div className="grid gap-6 md:grid-cols-[1fr_360px]">
      <div className="space-y-4">
        {showFulfillmentChooser && (
          <Card>
            <CardContent className="p-5">
              <h3 className="font-semibold mb-3">How would you like your order?</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                <FulfillmentChoice value="DELIVERY" current={fulfillmentType} onChange={setFulfillmentType} icon={Bike} title="Delivery" subtitle="To your door" />
                {fulfillment.selfPickupEnabled && (
                  <FulfillmentChoice value="PICKUP" current={fulfillmentType} onChange={setFulfillmentType} icon={ShoppingBag} title="Pickup" subtitle="Collect yourself" />
                )}
              </div>
            </CardContent>
          </Card>
        )}

        {isDelivery && (
          <Card>
            <CardContent className="p-5">
              <h3 className="font-semibold mb-3">Deliver to</h3>
              {addresses.length === 0 ? (
                <p className="text-sm text-muted-foreground">No addresses yet. <Link href={newAddressHref} className="text-primary underline">Add one</Link>.</p>
              ) : (
                <div className="space-y-2">
                  {addresses.map((a) => (
                    <label key={a.id} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 hover:bg-accent ${addressId === a.id ? 'border-primary bg-primary/5' : ''}`}>
                      <input type="radio" className="mt-1" checked={addressId === a.id} onChange={() => setAddressId(a.id)} />
                      <div className="flex-1">
                        <div className="text-sm font-medium">{a.label}</div>
                        <div className="text-sm text-muted-foreground">
                          {a.line1}{a.line2 ? `, ${a.line2}` : ''}, {a.city} {a.postalCode}
                        </div>
                      </div>
                    </label>
                  ))}
                  <Link href={newAddressHref} className="text-sm text-primary hover:underline">+ Add another address</Link>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {isPickup && (
          <Card>
            <CardContent className="p-5">
              <h3 className="font-semibold mb-2 flex items-center gap-2"><MapPin className="size-4 text-primary" /> Pick up at {fulfillment.branchName}</h3>
              <p className="text-sm text-muted-foreground">{fulfillment.branchAddress}</p>
              <p className="mt-2 text-xs text-muted-foreground">No delivery fee. You'll get a pickup code to show at the counter when your order is ready.</p>
            </CardContent>
          </Card>
        )}

        {fulfillment.scheduledOrdersEnabled && (
          <Card>
            <CardContent className="p-5">
              <h3 className="font-semibold mb-3 flex items-center gap-2"><CalendarClock className="size-4 text-primary" /> When?</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                <FulfillmentChoice value="now" current={schedule} onChange={setSchedule} title="Order now" subtitle="As soon as possible" />
                <FulfillmentChoice value="later" current={schedule} onChange={setSchedule} title="Schedule for later" subtitle="Pick a date & time" />
              </div>
              {closedLabel && <p className="mt-3 text-sm text-muted-foreground">{closedLabel}. Pick a time when the restaurant is open.</p>}
              {schedule === 'later' && (
                <div className="mt-3">
                  <Label htmlFor="scheduledAt">Scheduled time</Label>
                  <Input
                    id="scheduledAt"
                    type="datetime-local"
                    className="mt-2"
                    value={scheduledAt}
                    // Local wall-clock time, as this input expects. The server's zone may differ.
                    suppressHydrationWarning
                    min={istInputValue(new Date(Date.now() + 60_000))}
                    max={istInputValue(new Date(Date.now() + MAX_SCHEDULE_DAYS * 86_400_000))}
                    onChange={(e) => setScheduledAt(e.target.value)}
                  />
                </div>
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardContent className="p-5">
            <h3 className="font-semibold mb-3">Coupon</h3>
            <div className="flex gap-2">
              <Input placeholder="WELCOME50" value={coupon} onChange={(e) => setCoupon(e.target.value)} />
              <Button onClick={applyCoupon} variant="outline">Apply</Button>
            </div>
            {pricing?.autoCoupon && pricing.couponApplied && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                <p className="text-success">✓ Code {pricing.autoCoupon} added for you. You save {exactMoney(pricing.discountAmount)}</p>
                <Button size="sm" variant="ghost" onClick={() => setAutoDeclined(true)}>Remove</Button>
              </div>
            )}
            {appliedCoupon && pricing?.code && (pricing.code.applied
              ? <p className="mt-2 text-sm text-success">{pricing.code.freeDelivery ? <>✓ Delivery is free with this code.</> : <>✓ Code applied. You save {exactMoney(pricing.code.amountOff)}</>}</p>
              : <p role="alert" className="mt-2 text-sm text-destructive">{pricing.code.message}</p>)}
          </CardContent>
        </Card>

        {!testMode && (
          <Card>
            <CardContent className="p-5 space-y-3">
              <h3 className="font-semibold">Use rewards</h3>
              <label className="flex items-center justify-between gap-3 rounded-lg border p-3">
                <div className="flex items-center gap-2"><Wallet className="size-4" /><div><div className="text-sm">Wallet — {exactMoney(walletBalance)} available</div><div className="text-xs text-muted-foreground">Up to {exactMoney(WALLET_MAX_PER_ORDER)} per order</div></div></div>
                <Switch checked={walletApply} onCheckedChange={setWalletOn} />
              </label>
              <label className="flex items-center justify-between gap-3 rounded-lg border p-3">
                <div className="flex items-center gap-2"><Sparkles className="size-4" /><div><div className="text-sm">Loyalty — {loyaltyPoints} pts (1 pt = ₹1)</div><div className="text-xs text-muted-foreground">Up to {LOYALTY_MAX_REDEEM_PER_ORDER} pts per order</div></div></div>
                <Switch checked={loyaltyApply} onCheckedChange={setLoyaltyOn} />
              </label>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardContent className="p-5">
            <fieldset>
              <legend className="font-semibold mb-3">How would you like to pay?</legend>
              <div className="grid gap-2">
                {onlineAvailable && (
                  <PaymentChoice
                    checked={payingOnline && !useYoupi}
                    onSelect={() => { setYoupiSelected(false); setPaymentMethod(onlineMethod); }}
                    icon={Smartphone}
                    title="Pay online"
                    subtitle={GATEWAY_LABEL[onlineMethod].methods}
                  />
                )}
                {youpiEnabled && (
                  <PaymentChoice
                    checked={useYoupi}
                    onSelect={() => { setYoupiSelected(true); setPaymentMethod(onlineMethod); }}
                    icon={Smartphone}
                    title="UPI (Flavrly PG — experimental)"
                    subtitle="Pay by UPI. Confirmed after your bank verifies it."
                  />
                )}
                {!isPickup && (
                  <PaymentChoice
                    checked={paymentMethod === 'COD'}
                    onSelect={() => { setYoupiSelected(false); setPaymentMethod('COD'); }}
                    icon={Banknote}
                    title="Cash on Delivery"
                    subtitle="Pay the rider"
                  />
                )}
              </div>
            </fieldset>
            {gateway && payingOnline && !useYoupi && (
              <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
                <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                <span>
                  Payment is handled by {GATEWAY_LABEL[gateway].name} on its own secure page. We never see your card number or UPI PIN.
                </span>
              </p>
            )}
            {isPickup && canPayOnline && <p className="mt-3 text-xs text-muted-foreground">{PICKUP_PREPAID}</p>}
            {!canPayOnline && (
              <p className="mt-2 text-xs text-muted-foreground">Online payment is not available for this restaurant right now.</p>
            )}
            {pricing && pricing.total <= 0 && (
              <p className="mt-2 text-sm text-success">Your wallet and rewards cover this order — nothing more to pay.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <Label htmlFor="notes">Order notes</Label>
            <Input id="notes" maxLength={500} className="mt-2" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. less spicy, ring the bell" />
          </CardContent>
        </Card>
      </div>

      <aside className="md:sticky md:top-20 self-start">
        <Card>
          <CardContent className="p-5">
            <h3 className="font-semibold">Order summary</h3>
            <ul className="mt-3 space-y-1 text-sm">
              {lines.map((l) => (
                <li key={l.id} className="flex justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block truncate">{l.quantity}× {l.name}</span>
                    {(l.variantName || l.modifiersSummary) && <span className="block text-xs text-muted-foreground" translate="no">{[l.variantName, l.modifiersSummary].filter(Boolean).join(' • ')}</span>}
                  </span>
                  <span>{exactMoney(l.unitPrice * l.quantity)}</span>
                </li>
              ))}
            </ul>
            {pricing && (
              <dl className="mt-4 space-y-1 text-sm border-t pt-3">
                <Row label="Subtotal" value={exactMoney(pricing.subtotal)} />
                {pricing.discountAmount > 0 && <Row label="Discount" value={'−' + exactMoney(pricing.discountAmount)} />}
                {pricing.walletApplied > 0 && <Row label="Wallet" value={'−' + exactMoney(pricing.walletApplied)} />}
                {pricing.loyaltyApplied > 0 && <Row label="Loyalty" value={'−' + exactMoney(pricing.loyaltyApplied)} />}
                {pricing.signupBonusApplied > 0 && <Row label="Signup bonus" value={'−' + exactMoney(pricing.signupBonusApplied)} />}
                <Row label={`Tax (${pricing.taxRatePct ?? ''}%)`} value={exactMoney(pricing.taxAmount)} />
                {pricing.packagingFee > 0 && (
                  <Row label="Restaurant Packaging" value={exactMoney(pricing.packagingFee)} />
                )}
                {isDelivery && (
                  <Row label={`Delivery${pricing.distanceKm ? ` (~${pricing.distanceKm} km)` : ''}`} value={pricing.deliveryFee === 0 && (pricing.zone || pricing.code?.freeDelivery) ? 'Free' : exactMoney(pricing.deliveryFee)} />
                )}
                {isDelivery && pricing.zone && (
                  <p className="text-xs text-muted-foreground">
                    Arrives in ~{pricing.zone.etaMinutes} min
                    {pricing.zone.minOrderPaise > 0 ? ` · Minimum order ${exactMoney(pricing.zone.minOrderPaise / 100)}` : ''}
                  </p>
                )}
                {isDelivery && zoneBlock && (
                  <div role="alert" className="mt-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive break-words">
                    {zoneBlock.message}
                    {zoneBlock.reason === 'PIN_REQUIRED' && (
                      <Link href={setPinHref} className="mt-1 block font-semibold underline">Set this address on the map</Link>
                    )}
                  </div>
                )}
                <div className="flex justify-between border-t pt-2 mt-2 font-semibold text-base">
                  <span>Total</span><span>{exactMoney(pricing.total)}</span>
                </div>
                {freebie?.qualifying && (
                  <div className="mt-2 flex items-start gap-2 rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-sm text-success">
                    <Gift className="size-4 shrink-0 mt-0.5" />
                    <span>You've earned a free <span className="font-semibold" translate="no">{freebie.qualifying.itemName}</span>! It'll be added to your order.</span>
                  </div>
                )}
                {!freebie?.qualifying && freebie?.nextThreshold && (
                  <div className="mt-2 flex items-start gap-2 rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground">
                    <Gift className="size-4 shrink-0 mt-0.5 text-primary" />
                    <span>Spend {exactMoney(freebie.nextThreshold.amountAway)} more for a free <span className="font-medium text-foreground" translate="no">{freebie.nextThreshold.itemName}</span>.</span>
                  </div>
                )}
              </dl>
            )}
            {quoteError && (
              <div role="alert" className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive break-words">
                {quoteError}
              </div>
            )}
            {blocked && (
              <div role="alert" className="mt-3 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm break-words">
                {blocked}
              </div>
            )}
            {testMode && (
              <TestNote className="mt-3">
                <p>Test mode. Orders placed now are not cooked or delivered, and no real money is taken.</p>
                {gateway === 'RAZORPAY' && payingOnline && !useYoupi && <p className="mt-1"><a href="https://razorpay.com/docs/payments/payments/test-card-details/" target="_blank" rel="noreferrer" className="underline">Card numbers for testing, on Razorpay’s own page</a></p>}
              </TestNote>
            )}
            <Button className="mt-4 w-full" size="lg" onClick={placeOrder} disabled={busy || quoting || !!blocked || !pricing || !!quoteError || (isDelivery && !!zoneBlock)}>
              {busy ? 'Placing order…' : quoting ? 'Working out the total…' : !pricing ? 'Place order' : payingOnline && pricing?.total > 0 ? `Pay ${exactMoney(pricing.total)}` : `Place order · ${exactMoney(pricing?.total ?? 0)}`}
            </Button>
            <p className="mt-2 text-xs text-muted-foreground text-center">By placing this order you agree to our <Link href="/terms" className="underline">Terms</Link> and <Link href="/refunds" className="underline">Refund Policy</Link>.</p>
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between"><dt className="text-muted-foreground">{label}</dt><dd>{value}</dd></div>;
}

// Generic selectable tile reused by the fulfillment-type chooser and the
// now/later schedule toggle. `value` is parameterised so each caller stays
// type-safe over its own union.
function FulfillmentChoice<T extends string>({ value, current, onChange, title, subtitle, icon: Icon }: {
  value: T;
  current: T;
  onChange: (v: T) => void;
  title: string;
  subtitle: string;
  icon?: React.ComponentType<{ className?: string }>;
}) {
  const active = current === value;
  return (
    <button
      type="button"
      onClick={() => onChange(value)}
      className={`text-left rounded-lg border p-3 hover:bg-accent ${active ? 'border-primary bg-primary/5' : ''}`}
    >
      <div className="text-sm font-medium flex items-center gap-1.5">{Icon && <Icon className="size-4 text-primary" />}{title}</div>
      <div className="text-xs text-muted-foreground">{subtitle}</div>
    </button>
  );
}

function PaymentChoice({ checked, onSelect, title, subtitle, icon: Icon }: {
  checked: boolean;
  onSelect: () => void;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}) {
  return (
    <label
      className={`flex min-h-[60px] cursor-pointer items-center gap-3 rounded-lg border p-3 hover:bg-accent has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${checked ? 'border-primary bg-primary/5' : ''}`}
    >
      <input type="radio" name="payment" className="size-4 shrink-0 accent-primary" checked={checked} onChange={onSelect} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{subtitle}</span>
      </span>
      <Icon className="size-5 shrink-0 text-primary" />
    </label>
  );
}
