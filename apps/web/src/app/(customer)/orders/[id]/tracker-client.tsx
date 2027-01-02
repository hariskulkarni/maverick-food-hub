'use client';
import { realPhone } from '@/lib/brand-sample';
import imageLoader from '@/lib/image-loader';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { OrderStatusBadge } from '@/components/order-status-badge';
import { cn, customerStatusLabel, fmtDate, orderSteps, stepStatus } from '@/lib/utils';
import { useSSE } from '@/hooks/use-sse';
import { toast } from 'sonner';
import { CheckCircle2, Clock, ChefHat, Package, Bike, MapPin, Phone, MessageCircle, Sparkles, Copy, KeyRound, ShieldCheck, Star, MessageSquarePlus, Lock, MessageSquareText, Download } from 'lucide-react';
import { brand } from '@/lib/brand';
import { etaRangeText, kmText } from '@/lib/geo/map-math';
import DeliveryMap from './delivery-map';
import { ReorderButton } from '../reorder-button';
import { FeedbackDialog, type FeedbackLite } from '../feedback-dialog';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { apiErrorMessage, canPayNow, exactMoney, orderPaymentState } from '@/lib/checkout-helpers';
import { isUnpaid, itemOptions } from '@/lib/kot';
import { googleMapsUrl } from '@/lib/geo/place';
import { usePayNow } from '../use-pay-now';
import { PaymentCard, type BenefitsReturned, type RefundView } from './payment-card';
import { stageEtaMinutes } from './stage-eta';
import { PrepTimer } from '@/components/orders/prep-time';
import { isCooking, prepMessage } from '@/lib/prep-time';
import { PushToggle } from '@/components/push/push-toggle';
import { CallRiderButton } from '@/components/rider/call-rider-button';
import { IST_TIME_ZONE } from '@/lib/ist';
import { GoogleReviewBlock } from '@/components/reviews/google-review-button';
import { TestBadge } from '@/components/test-mode';

/** What the page uses from GET /api/delivery/eta/[orderId]. */
interface LiveEta { etaMin: number | null; remainingKm?: number; polyline?: string; source: string; routeSource?: string }

export function OrderTrackerClient({
  order: initial,
  refunds = [],
  noRefund = false,
  returned,
  existingFeedback: initialFeedback = null,
  deliveredAt = null,
  feedbackWindowEndsAt = null,
  googleReviewUrl = null,
  reviewToken = null
}: {
  order: any;
  refunds?: RefundView[];
  noRefund?: boolean;
  returned?: BenefitsReturned;
  existingFeedback?: FeedbackLite | null;
  deliveredAt?: string | null;
  feedbackWindowEndsAt?: string | null;
  googleReviewUrl?: string | null;
  reviewToken?: string | null;
}) {
  const router = useRouter();
  const [order, setOrder] = useState(initial);
  // router.refresh() sends a new server render; keep live-only fields such as riderLocation.
  useEffect(() => setOrder((o: any) => ({ ...o, ...initial })), [initial]);
  const [feedback, setFeedback] = useState<FeedbackLite | null>(initialFeedback);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const feedbackWindowClosed = feedbackWindowEndsAt
    ? new Date(feedbackWindowEndsAt).getTime() < Date.now()
    : false;
  const [celebrating, setCelebrating] = useState(false);
  // From the order's own location feed, for the map.
  const [riderPos, setRiderPos] = useState<{ lat: number; lng: number } | null>(null);
  const lastStatusRef = useRef<string>(initial.status);
  // One-shot guards — keyed by order so a flaky SSE reconnect can't double-fire.
  const nearbyFiredRef = useRef<Set<string>>(new Set());
  const reachedFiredRef = useRef<Set<string>>(new Set());

  useSSE(`order:${order.id}`, {
    onMessage: (evt: any) => {
      if (evt.kind === 'status') {
        setOrder((o: any) => ({ ...o, status: evt.status, estimatedReadyAt: evt.estimatedReadyAt ?? o.estimatedReadyAt, statusEvents: [...(o.statusEvents ?? []), { status: evt.status, createdAt: evt.at }] }));
        // Payment, refund and rider details are not in the event, so load them.
        router.refresh();
        // Push-style toast on RIDER_REACHED_CUSTOMER — fires once per order.
        if (evt.status === 'RIDER_REACHED_CUSTOMER' && !reachedFiredRef.current.has(order.id)) {
          reachedFiredRef.current.add(order.id);
          toast.success('Your rider is at the door — please head out with your OTP.');
        }
      }
      if (evt.kind === 'assigned') router.refresh();
      if (evt.kind === 'eta' && evt.readyAt) setOrder((o: any) => ({ ...o, estimatedReadyAt: evt.readyAt }));
      if (evt.kind === 'location') {
        const pos = { lat: evt.lat, lng: evt.lng };
        setRiderPos(pos);
        setOrder((o: any) => ({ ...o, riderLocation: pos }));
      }
      if (evt.kind === 'rider_arrived') {
        toast.success(evt.phase === 'pickup' ? 'Rider has arrived at the restaurant' : 'Rider has arrived');
      }
      if (evt.kind === 'rider:nearby' && !nearbyFiredRef.current.has(order.id)) {
        nearbyFiredRef.current.add(order.id);
        toast.info('Your rider is 2 min away');
      }
    }
  });

  // A live event can be missed, by a locked phone or a short loss of signal. The hand-over code and the rider come
  // only from the server, so a running order is loaded again now and then.
  const over = /^(DELIVER(ED|Y_FAILED)|CANCELLED|REFUND)/.test(order.status);
  useEffect(() => {
    const again = () => { if (document.visibilityState === 'visible') router.refresh(); };
    document.addEventListener('visibilitychange', again);
    const timer = over ? undefined : setInterval(again, 30_000);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', again); };
  }, [router, over]);

  // Trigger celebration on DELIVERED transition
  useEffect(() => {
    if (order.status === 'DELIVERED' && lastStatusRef.current !== 'DELIVERED') {
      setCelebrating(true);
      const t = setTimeout(() => setCelebrating(false), 4_000);
      return () => clearTimeout(t);
    }
    lastStatusRef.current = order.status;
  }, [order.status]);

  const onTheWay = stepStatus(order.status) === 'OUT_FOR_DELIVERY';

  // The feed only tells about moves, so ask once where the rider is now.
  useEffect(() => {
    if (!onTheWay) return;
    fetch(`/api/orders/${order.id}/location`).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (d?.rider) setRiderPos((now) => now ?? d.rider);
    }).catch(() => {});
  }, [onTheWay, order.id]);

  // Arrival time and road line, worked out by the server about once a minute.
  const [eta, setEta] = useState<LiveEta | null>(null);
  useEffect(() => {
    if (!onTheWay) return;
    let stopped = false;
    const load = async () => {
      if (document.hidden) return;
      try {
        const r = await fetch(`/api/delivery/eta/${order.id}`, { cache: 'no-store' });
        const d = r.ok ? ((await r.json()) as LiveEta) : null;
        // Without the rider's place the answer is only a guess from the clock: show nothing then.
        if (!stopped) setEta(d?.etaMin != null && d.source === 'RIDER_GPS' ? d : null);
      } catch { /* keep the last answer; the next try is a minute away */ }
    };
    void load();
    const t = setInterval(load, 60_000);
    document.addEventListener('visibilitychange', load);
    return () => { stopped = true; clearInterval(t); document.removeEventListener('visibilitychange', load); };
  }, [onTheWay, order.id]);

  // Customer drop coordinates — used by the map. May be null on legacy orders without geocoded addresses.
  const dropPoint = useMemo(() => (
    order.address?.latitude != null && order.address?.longitude != null
      ? { lat: Number(order.address.latitude), lng: Number(order.address.longitude) }
      : null
  ), [order.address?.latitude, order.address?.longitude]);

  // At the door, or when the customer was not reached, there is no arrival left to announce.
  const riding = order.status === 'PICKED_UP' || order.status === 'OUT_FOR_DELIVERY';
  const liveEta = riding && eta?.etaMin != null ? { ...eta, minutes: eta.etaMin, estimate: eta.routeSource !== 'road' } : null;

  const steps = orderSteps(order.fulfillmentType);
  const label = (status: string) => customerStatusLabel(status, order.fulfillmentType);
  const idx = steps.indexOf(stepStatus(order.status));
  const isTerminal = /^(CANCELLED|REFUND)/.test(order.status);
  const isDelivered = order.status === 'DELIVERED';
  // REFUND_PENDING without a refund is our own queue for review. A refund label would suggest one.
  const underReview = order.status === 'REFUND_PENDING' && noRefund;
  const events: any[] = underReview ? order.statusEvents.filter((e: any) => e.status !== 'REFUND_PENDING') : order.statusEvents;

  // Null until the page is live in the browser: the server's clock would not match.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
    // Restarted when the kitchen sets a time, so an old clock never misjudges it.
  }, [order.status, order.estimatedReadyAt]);
  // One arrival time on the page: the live one when there is one.
  const etaMins = now == null || liveEta ? null : stageEtaMinutes(order, now);
  const prep = now == null ? null : prepMessage(order, now);

  // What the customer has to show or read out. It stands first once it is needed, and above the dishes before that.
  const codeCard = over || isUnpaid(order.status) ? null
    : order.fulfillmentType === 'PICKUP'
      ? order.pickupCode && !order.pickupCodeVerified && <PickupCodeCard code={order.pickupCode} status={order.status} />
      : order.deliveryOtp && !order.deliveryOtpVerified && <DeliveryOtpCard otp={order.deliveryOtp} status={order.status} />;
  const codeNow = order.fulfillmentType === 'PICKUP' ? order.status === 'READY' : onTheWay;

  return (
    <div className="container py-8 max-w-4xl">
      {celebrating && <Confetti />}

      <header className="flex flex-wrap items-center justify-between gap-3 mb-6 reveal">
        <div>
          <h1 className="display text-xl md:text-2xl lg:text-3xl font-semibold flex items-center gap-2 md:gap-3 flex-wrap">
            <span>Order <span className="font-mono">{order.code}</span></span>
            <TestBadge code={order.code} />
            <OrderStatusBadge status={underReview ? events.at(-1)?.status ?? order.status : order.status} fulfillmentType={order.fulfillmentType} />
          </h1>
          {order.branch?.restaurant && <p className="font-medium" translate="no">{order.branch.restaurant.name}</p>}
          <p className="text-sm text-muted-foreground">Placed {fmtDate(order.placedAt)}</p>
          {isTerminal && order.cancelReason && <p className="mt-1 text-sm">Why it was cancelled: {order.cancelReason}</p>}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className="rounded-full border bg-muted px-2 py-0.5 text-[11px] font-medium">
              {order.fulfillmentType === 'PICKUP' ? '🥡 Pickup' : order.fulfillmentType === 'DINE_IN' ? '🍽️ Dine-in' : '🛵 Delivery'}
            </span>
            {order.scheduledFor && (
              <span className="rounded-full border bg-primary/10 text-primary px-2 py-0.5 text-[11px] font-medium inline-flex items-center gap-1">
                <Clock className="size-3" /> Scheduled {new Date(order.scheduledFor).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: IST_TIME_ZONE })}
              </span>
            )}
          </div>
        </div>
        {/* Support buttons — stack vertically on mobile, side-by-side on sm+.
            44×44 tap targets enforced on mobile. */}
        {(brand.supportPhone || brand.supportWhatsapp) && (
        <div className={`grid ${brand.supportPhone && brand.supportWhatsapp ? 'grid-cols-2' : 'grid-cols-1'} gap-2 w-full sm:w-auto sm:flex`}>
          {brand.supportPhone && (
          <a href={`tel:${brand.supportPhone}`} className="inline-flex h-11 sm:h-9 items-center justify-center gap-2 rounded-md border px-3 text-sm hover:bg-accent tap-press">
            <Phone className="size-4" /> Support
          </a>
          )}
          {brand.supportWhatsapp && (
          <a
            href={`https://wa.me/${brand.supportWhatsapp.replace(/\D/g, '')}?text=Order%20${encodeURIComponent(order.code)}`}
            target="_blank" rel="noreferrer"
            className="inline-flex h-11 sm:h-9 items-center justify-center gap-2 rounded-md border px-3 text-sm hover:bg-accent tap-press"
          >
            <MessageCircle className="size-4" /> WhatsApp
          </a>
          )}
        </div>
        )}
      </header>

      {codeNow && codeCard}

      {/* ───────────────────────── Unpaid online order ───────────────────────── */}
      {canPayNow(order) && <PayNowCard order={order} />}

      {/* ───────────────────────── Progress stepper ───────────────────────── */}
      {!isTerminal && (
        <Card className="mb-6 overflow-hidden">
          <CardContent className="p-6">
            {prep && (
              <div className={cn('mb-5 flex items-start gap-3 rounded-xl border p-4', prep.late ? 'border-warning/40 bg-warning/10' : 'border-primary/30 bg-primary/5')}>
                {prep.late ? <Clock className="mt-0.5 size-5 shrink-0" aria-hidden /> : <ChefHat className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />}
                <div className="min-w-0">
                  <p className="font-semibold">{prep.title}</p>
                  {!prep.late && isCooking(order) && order.estimatedReadyAt && <PrepTimer readyAt={order.estimatedReadyAt} onDone={() => setNow(Date.now())} />}
                  <p className="text-sm text-muted-foreground">{prep.detail}</p>
                </div>
              </div>
            )}
            {/* Read out only when the time or the news changes, never every minute. */}
            <p role="status" className="sr-only">{prep?.announce}</p>
            <Stepper progression={steps} idx={idx} label={label} />
            <div className="mt-5 flex items-center justify-between text-sm">
              <p className="text-muted-foreground">
                {idx < 0 && (canPayNow(order) ? 'Starts once your payment is confirmed.' : 'Waiting for confirmation…')}
                {idx >= 0 && !isDelivered && (
                  <>
                    Currently: <span className="font-medium text-foreground">{label(order.status)}</span>
                  </>
                )}
                {isDelivered && <span className="text-success font-medium inline-flex items-center gap-1.5"><Sparkles className="size-4" /> {label('DELIVERED')} — hope you enjoy your meal!</span>}
              </p>
              {etaMins != null && (
                <div className="text-xs text-muted-foreground inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary px-2.5 py-1 font-medium">
                  <Clock className="size-3" /> Delivery in ~{etaMins} min
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {!codeNow && codeCard}

      {/* ───────────────────────── Delivered hero ───────────────────────── */}
      {isDelivered && (
        <Card className="mb-6 overflow-hidden border-success/30 bg-gradient-to-br from-success/5 via-card to-warning/5 burst">
          <CardContent className="p-6 flex items-center gap-4">
            <div className="grid size-14 place-items-center rounded-2xl bg-success text-success-foreground ring-4 ring-success/20 shadow-lg">
              <CheckCircle2 className="size-7" />
            </div>
            <div className="flex-1">
              <div className="display text-xl font-semibold">{label('DELIVERED')}. Enjoy! 🎉</div>
              <div className="text-sm text-muted-foreground">{order.fulfillmentType === 'DELIVERY' ? 'Your order arrived at the door.' : 'Your order is complete.'}</div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ───────────────────────── Feedback CTA ───────────────────────── */}
      {isDelivered && (
        <FeedbackCta
          hasFeedback={!!feedback}
          windowClosed={feedbackWindowClosed}
          onOpen={() => setFeedbackOpen(true)}
        />
      )}
      {/* Same Google block at every rating, before and after feedback (no gating). */}
      {isDelivered && googleReviewUrl && (
        <div className="mb-6">
          <GoogleReviewBlock
            href={googleReviewUrl}
            trackUrl={reviewToken ? `/api/review-requests/${encodeURIComponent(reviewToken)}/google` : undefined}
          />
        </div>
      )}

      {/* ───────────────────────── Live ETA pill + Map ───────────────────────── */}
      {onTheWay && (
        <>
          {liveEta && (
            <div className="mb-3 flex justify-center" role="status">
              {liveEta.minutes <= 3 ? (
                // ≤3 min, handover included: swap to "almost here" copy + a slow pulse so the
                // customer notices without us having to flash anything.
                <div className="inline-flex items-center gap-2 rounded-full bg-success text-success-foreground px-4 py-2 text-sm font-semibold shadow-lg shadow-success/30 pulse-soft">
                  <Bike className="size-4" />
                  Your rider is almost here — please be ready
                </div>
              ) : (
                <div className="inline-flex items-center gap-2 rounded-full bg-primary text-primary-foreground px-4 py-2 text-sm font-semibold shadow-md shadow-primary/30">
                  <Clock className="size-4" />
                  Arriving in {etaRangeText(liveEta.minutes, liveEta.estimate)}
                  {liveEta.remainingKm != null && ` · ${kmText(liveEta.remainingKm)} away`}
                  {liveEta.estimate && ' (estimate)'}
                </div>
              )}
            </div>
          )}
          {/* One map for every width: full-bleed on phones (the negative inset matches the container's px-4), framed from md up. */}
          <div className="-mx-4 mb-6 border-y bg-card md:mx-0 md:rounded-xl md:border md:p-3">
            <DeliveryMap
              branch={order.branch?.latitude != null && order.branch?.longitude != null
                ? { lat: order.branch.latitude, lng: order.branch.longitude }
                : null}
              delivery={dropPoint}
              rider={riderPos}
              polyline={liveEta?.estimate ? undefined : liveEta?.polyline}
            />
          </div>
        </>
      )}

      {/* ───────────────────────── Body ───────────────────────── */}
      <div className="grid gap-6 md:grid-cols-2">
        <Card className="card-lift">
          <CardContent className="p-5">
            <h3 className="font-semibold mb-3">Items</h3>
            <ul className="space-y-2 text-sm">
              {order.items.map((i: any) => (
                <li key={i.id} className="flex justify-between">
                  <span>
                    {i.quantity}× {i.name}
                    {itemOptions(i) && <span className="block text-xs text-muted-foreground" translate="no">{itemOptions(i)}</span>}
                  </span>
                  <span className="font-medium">{exactMoney(Number(i.unitPrice) * i.quantity)}</span>
                </li>
              ))}
            </ul>
            <hr className="my-3" />
            <dl className="space-y-1 text-sm">
              <Row label="Subtotal" value={exactMoney(Number(order.subtotal))} />
              {Number(order.discountAmount) > 0 && <Row label="Discount" value={'−' + exactMoney(Number(order.discountAmount))} accent="text-success" />}
              {Number(order.walletApplied) > 0 && <Row label="Wallet" value={'−' + exactMoney(Number(order.walletApplied))} accent="text-success" />}
              {Number(order.loyaltyApplied) > 0 && <Row label="Loyalty" value={'−' + exactMoney(Number(order.loyaltyApplied))} accent="text-success" />}
              {Number(order.signupBonusApplied) > 0 && <Row label="Signup bonus" value={'−' + exactMoney(Number(order.signupBonusApplied))} accent="text-success" />}
              <Row label="Tax" value={exactMoney(Number(order.taxAmount))} />
              {Number(order.packagingFee ?? 0) > 0 && (
                <Row label="Restaurant Packaging" value={exactMoney(Number(order.packagingFee))} />
              )}
              {(order.fulfillmentType === 'DELIVERY' || Number(order.deliveryFee) > 0) && <Row label="Delivery" value={exactMoney(Number(order.deliveryFee))} />}
              <div className="flex justify-between border-t pt-2 mt-2 text-base font-semibold">
                <span>Total</span><span className="text-primary">{exactMoney(Number(order.total))}</span>
              </div>
            </dl>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <PaymentCard order={order} refunds={refunds} noRefund={noRefund} returned={returned} />

          {order.fulfillmentType === 'PICKUP' && !isDelivered && !isTerminal && order.branch?.line1 && <CollectFromCard branch={order.branch} />}

          {order.address && (
            <Card className="card-lift">
              <CardContent className="p-5">
                <h3 className="font-semibold mb-2 flex items-center gap-2"><MapPin className="size-4 text-primary" /> Delivery to</h3>
                <p className="text-sm">{order.address.line1}{order.address.line2 ? `, ${order.address.line2}` : ''}, {order.address.city} {order.address.postalCode}</p>
              </CardContent>
            </Card>
          )}

          {order.assignment?.rider && order.status !== 'DELIVERED' && (
            <Card className="card-lift">
              <CardContent className="p-5">
                <h3 className="font-semibold mb-2 flex items-center gap-2"><Bike className="size-4 text-primary" /> Your rider</h3>
                <div className="text-sm" translate="no">{order.assignment.rider.user.name}</div>
                <div className="text-xs text-muted-foreground">{order.assignment.rider.vehicleNumber}</div>
                <div className="mt-3">
                  <CallRiderButton orderId={order.id} />
                </div>
              </CardContent>
            </Card>
          )}

          {isDelivered && order.assignment?.deliveryPhotoUrl && (
            <Card className="card-lift overflow-hidden">
              <img src={imageLoader({ src: order.assignment.deliveryPhotoUrl, width: 1080 })} loading="lazy" alt="Your order at handover" className="h-40 w-full object-cover" />
              <p className="p-3 text-xs text-muted-foreground">Photo taken by {order.assignment.rider?.user?.name ?? 'the rider'} at handover</p>
            </Card>
          )}

          {!isDelivered && !isTerminal && (
            <PushToggle description={order.fulfillmentType === 'DELIVERY' ? undefined : 'Get push alerts when your order is confirmed, being prepared and ready.'} />
          )}

          {isDelivered && (
            <Card className="card-lift">
              <CardContent className="p-5">
                <h3 className="font-semibold mb-2 flex items-center gap-2"><Sparkles className="size-4 text-primary" /> Loved it?</h3>
                <p className="text-sm text-muted-foreground mb-3">Rebuild this cart in one tap — same items, same restaurant.</p>
                <ReorderButton orderId={order.id} className="w-full tap-press" />
              </CardContent>
            </Card>
          )}

          {isDelivered && (
            <Button asChild variant="outline" className="w-full">
              <a href={`/api/orders/${order.id}/invoice`} download><Download className="size-4" /> Download bill</a>
            </Button>
          )}

          {/* Desktop timeline — list inside a single card. */}
          <Card className="hidden md:block card-lift">
            <CardContent className="p-5">
              <h3 className="font-semibold mb-3 flex items-center gap-2"><Clock className="size-4 text-primary" /> Timeline</h3>
              <ul className="space-y-2.5 text-sm">
                {events.map((e: any, i: number) => (
                  <li key={i} className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-2">
                      <span className="size-1.5 rounded-full bg-primary" />
                      {label(e.status)}
                    </span>
                    <span className="text-muted-foreground text-xs font-mono">{new Date(e.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: IST_TIME_ZONE })}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>

          {/* Mobile timeline — each event is its own card in a single column.
              Reads as a real status feed, not a buried list. */}
          <div className="md:hidden space-y-2">
            <h3 className="font-semibold flex items-center gap-2 px-1 mb-2"><Clock className="size-4 text-primary" /> Timeline</h3>
            {events.map((e: any, i: number) => (
              <Card key={i} className="rounded-2xl">
                <CardContent className="p-3 flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 text-sm">
                    <span className="size-2 rounded-full bg-primary" />
                    {label(e.status)}
                  </span>
                  <span className="text-muted-foreground text-xs font-mono">
                    {new Date(e.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: IST_TIME_ZONE })}
                  </span>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </div>

      {isDelivered && (
        <FeedbackDialog
          order={{ id: order.id, code: order.code, deliveredAt }}
          existing={feedback}
          readOnly={feedbackWindowClosed}
          open={feedbackOpen}
          onOpenChange={setFeedbackOpen}
          onSaved={async () => {
            // Refresh local copy so the CTA flips from "Share feedback" to
            // "Edit feedback" without a full page reload.
            try {
              const r = await fetch(`/api/customer/orders/${order.id}/feedback`);
              if (r.ok) {
                const d = await r.json();
                setFeedback(d.feedback ?? null);
              }
            } catch {}
          }}
        />
      )}
    </div>
  );
}

function FeedbackCta({ hasFeedback, windowClosed, onOpen }: { hasFeedback: boolean; windowClosed: boolean; onOpen: () => void }) {
  if (!hasFeedback && !windowClosed) {
    return (
      // Mobile: full-width gradient card with the CTA spanning the card width
      // below the copy. Desktop: side-by-side, button hugs the right edge.
      <Card className="mb-6 overflow-hidden border-primary/30 bg-gradient-to-br from-primary/10 via-warning/5 to-card card-lift rounded-2xl md:rounded-xl">
        <CardContent className="p-5 flex flex-col md:flex-row md:items-center gap-4">
          <div className="flex items-center gap-4">
            <div className="grid size-12 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30 shrink-0">
              <Star className="size-6 fill-primary-foreground" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-semibold">How was your order?</div>
              <div className="text-sm text-muted-foreground">Share feedback within 48h — it helps your kitchen and rider improve.</div>
            </div>
          </div>
          <Button onClick={onOpen} className="w-full md:w-auto h-11 md:h-10 md:ml-auto">
            <MessageSquarePlus className="size-4" /> Share feedback
          </Button>
        </CardContent>
      </Card>
    );
  }
  if (hasFeedback && !windowClosed) {
    return (
      <Card className="mb-6 overflow-hidden border-success/30 bg-success/5">
        <CardContent className="p-4 flex items-center gap-3">
          <CheckCircle2 className="size-5 text-success" />
          <div className="flex-1 text-sm">
            <span className="font-medium">Thanks for the feedback!</span>
            <span className="text-muted-foreground"> You can still tweak it during the 48-hour window.</span>
          </div>
          <Button variant="outline" size="sm" onClick={onOpen}>
            <MessageSquareText className="size-4" /> Edit feedback
          </Button>
        </CardContent>
      </Card>
    );
  }
  if (hasFeedback && windowClosed) {
    return (
      <Card className="mb-6 overflow-hidden">
        <CardContent className="p-4 flex items-center gap-3">
          <Lock className="size-5 text-muted-foreground" />
          <div className="flex-1 text-sm text-muted-foreground">Feedback closed (read-only)</div>
          <Button variant="ghost" size="sm" onClick={onOpen}>View</Button>
        </CardContent>
      </Card>
    );
  }
  return null;
}

const ICONS: any = { RECEIVED: CheckCircle2, ACCEPTED: CheckCircle2, PREPARING: ChefHat, READY: Package, OUT_FOR_DELIVERY: Bike, DELIVERED: CheckCircle2 };

function Stepper({ progression, idx, label }: { progression: readonly string[]; idx: number; label: (status: string) => string }) {
  const pct = idx < 0 ? 0 : (idx / (progression.length - 1)) * 100;
  return (
    <div className="relative">
      {/* PHONES (< md): vertical timeline. Each step is a full-width row with a
          left-rail icon + the long label on the right. The vertical line
          connecting steps runs through the rail at left:1.25rem. This avoids
          5-up label overflow at 360px wide. */}
      <ol className="md:hidden relative space-y-3">
        {/* Vertical track behind the icons. left = icon center (1.25rem = 20px),
            top/bottom offsets keep the line inside the first/last icon. */}
        <span
          aria-hidden
          className="absolute left-5 top-5 bottom-5 w-1 rounded-full bg-muted overflow-hidden"
        >
          <span
            className="block w-full rounded-full bg-gradient-to-b from-primary via-warning to-primary transition-all duration-700"
            style={{ height: `${pct}%` }}
          />
        </span>
        {progression.map((s, i) => (
          <li key={s} className="relative flex items-center gap-3 min-h-[40px]">
            <StepIcon done={i <= idx} active={i === idx} icon={ICONS[s]} />
            <span
              className={`text-sm leading-tight ${
                i <= idx ? 'font-semibold' : 'text-muted-foreground'
              }`}
            >
              {label(s)}
            </span>
          </li>
        ))}
      </ol>

      {/* md+: horizontal stepper, one column per step. */}
      <div className="hidden md:block relative">
        <div className="absolute left-5 right-5 top-5 h-1 rounded-full bg-muted overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-primary via-warning to-primary transition-all duration-700"
            style={{ width: `${pct}%`, backgroundSize: '200% 100%' }}
          />
        </div>
        <div className="relative grid gap-2" style={{ gridTemplateColumns: `repeat(${progression.length}, minmax(0, 1fr))` }}>
          {progression.map((s, i) => (
            <Step
              key={s}
              done={i <= idx}
              active={i === idx}
              label={label(s)}
              icon={ICONS[s]}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function Step({ done, active, label, icon: Icon }: { done: boolean; active: boolean; label: string; icon: any }) {
  return (
    <div className="flex flex-col items-center gap-1.5 relative">
      <StepIcon done={done} active={active} icon={Icon} />
      <div className={`text-[10px] md:text-[11px] text-center leading-tight ${done ? 'font-medium' : 'text-muted-foreground'}`}>{label}</div>
    </div>
  );
}

/**
 * Shared icon disc used by both the vertical (phone) and horizontal
 * (desktop) steppers — keeps colour and active-pulse logic in one place.
 */
function StepIcon({ done, active, icon: Icon }: { done: boolean; active: boolean; icon: any }) {
  return (
    <span
      className={`grid h-10 w-10 shrink-0 place-items-center rounded-full transition-all duration-500 relative z-10 ${
        done ? 'bg-primary text-primary-foreground shadow-lg shadow-primary/30' : 'bg-card border-2 border-muted text-muted-foreground'
      } ${active ? 'ring-saffron scale-110' : ''}`}
    >
      <Icon className="size-5" />
      {active && <span className="absolute inset-0 rounded-full bg-primary/30 pulse-soft" />}
    </span>
  );
}

/**
 * Always-visible delivery OTP card. Two visual states:
 *  - Pre-OUT_FOR_DELIVERY: muted, informational ("save this for when your rider arrives")
 *  - OUT_FOR_DELIVERY: prominent, pulsing ("hand this code to your rider now")
 */
function DeliveryOtpCard({ otp, status }: { otp: string; status: string }) {
  const [copied, setCopied] = useState(false);
  const isHandoffNow = stepStatus(status) === 'OUT_FOR_DELIVERY';

  async function copyOtp() {
    try {
      await navigator.clipboard.writeText(otp);
      setCopied(true);
      setTimeout(() => setCopied(false), 2_000);
    } catch {
      // Fallback for non-clipboard browsers — select and prompt
      window.prompt('Copy your delivery OTP', otp);
    }
  }

  const digits = otp.split('');

  return (
    <Card
      data-bug-mask
      className={`mb-6 card-lift overflow-hidden transition-all ${
        isHandoffNow
          ? 'border-2 border-primary bg-gradient-to-br from-primary/10 via-warning/5 to-card ring-saffron'
          : 'border-primary/30 bg-gradient-to-br from-primary/5 via-card to-card'
      }`}
    >
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold flex items-center gap-2 text-base">
              {isHandoffNow ? (
                <>
                  <span className="relative inline-flex">
                    <span className="size-2.5 rounded-full bg-primary" />
                    <span className="absolute inset-0 size-2.5 rounded-full bg-primary pulse-soft" />
                  </span>
                  Hand this code to your rider
                </>
              ) : (
                <>
                  <KeyRound className="size-4 text-primary" /> Your delivery code
                </>
              )}
            </h3>
            <p className="text-xs text-muted-foreground mt-1">
              {isHandoffNow
                ? 'Read it out only after your food is in hand. The rider enters it to close the order.'
                : 'Save this code — your rider will ask for it when they hand over your order.'}
            </p>
          </div>
          <button
            type="button"
            onClick={copyOtp}
            aria-label="Copy delivery OTP"
            className="shrink-0 inline-flex items-center gap-1 rounded-full border bg-card px-2.5 py-1 text-xs font-medium hover:border-primary hover:text-primary transition-colors tap-press"
          >
            {copied ? (<><CheckCircle2 className="size-3.5 text-success" /> Copied</>) : (<><Copy className="size-3.5" /> Copy</>)}
          </button>
        </div>

        {/* Big digit display — 4 boxed digits, monospaced */}
        <div className="mt-4 flex max-w-xs gap-2">
          {digits.map((d, i) => (
            <div
              key={i}
              className={`flex-1 aspect-[3/4] grid place-items-center rounded-xl font-mono font-bold text-3xl md:text-4xl tracking-tighter transition-all ${
                isHandoffNow
                  ? 'bg-primary text-primary-foreground shadow-lg shadow-primary/30'
                  : 'bg-card border-2 border-primary/20 text-primary'
              }`}
              style={isHandoffNow ? { animationDelay: `${i * 100}ms` } : undefined}
            >
              {d}
            </div>
          ))}
        </div>

        <div className="mt-3 flex items-center gap-2 text-[11px] text-muted-foreground">
          <ShieldCheck className="size-3.5 text-success shrink-0" />
          <span>{isHandoffNow ? 'Never share until your food is at the door.' : `You'll be prompted again when the rider is at your door.`}</span>
        </div>
      </CardContent>
    </Card>
  );
}

function CollectFromCard({ branch }: { branch: any }) {
  const address = `${branch.line1}, ${branch.city} ${branch.postalCode}`;
  const map = branch.latitude != null && branch.longitude != null
    ? googleMapsUrl({ lat: branch.latitude, lng: branch.longitude })
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${branch.restaurant.name}, ${address}`)}`;
  return (
    <Card className="card-lift">
      <CardContent className="p-5">
        <h3 className="font-semibold mb-2 flex items-center gap-2"><MapPin className="size-4 text-primary" /> Collect from</h3>
        <p className="text-sm font-medium" translate="no">{branch.restaurant.name}</p>
        {branch.name !== branch.restaurant.name && <p className="text-sm" translate="no">{branch.name}</p>}
        <p className="text-sm text-muted-foreground" translate="no">{address}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button asChild variant="outline" className="h-11"><a href={map} target="_blank" rel="noreferrer"><MapPin className="size-4" /> Open in Maps</a></Button>
          {realPhone(branch.phone) && <Button asChild variant="outline" className="h-11"><a href={`tel:${branch.phone}`}><Phone className="size-4" /> Call the restaurant</a></Button>}
        </div>
      </CardContent>
    </Card>
  );
}

function Row({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return <div className="flex justify-between"><dt className="text-muted-foreground">{label}</dt><dd className={accent}>{value}</dd></div>;
}

/**
 * Pickup handover code card — the self-pickup analogue of the delivery OTP.
 * Goes prominent (pulsing) once the order is READY so the customer knows to
 * head to the counter; muted beforehand. Staff verify this code at handover.
 */
function PickupCodeCard({ code, status }: { code: string; status: string }) {
  const [copied, setCopied] = useState(false);
  const isReady = status === 'READY';

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2_000);
    } catch {
      window.prompt('Copy your pickup code', code);
    }
  }

  const digits = code.split('');

  return (
    <Card
      data-bug-mask
      className={`mb-6 card-lift overflow-hidden transition-all ${
        isReady
          ? 'border-2 border-primary bg-gradient-to-br from-primary/10 via-warning/5 to-card ring-saffron'
          : 'border-primary/30 bg-gradient-to-br from-primary/5 via-card to-card'
      }`}
    >
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold flex items-center gap-2 text-base">
              {isReady ? (
                <>
                  <span className="relative inline-flex">
                    <span className="size-2.5 rounded-full bg-primary" />
                    <span className="absolute inset-0 size-2.5 rounded-full bg-primary pulse-soft" />
                  </span>
                  Ready — show this code at the counter
                </>
              ) : (
                <>
                  <KeyRound className="size-4 text-primary" /> Your pickup code
                </>
              )}
            </h3>
            <p className="text-xs text-muted-foreground mt-1">
              {isReady
                ? 'Your order is ready for collection. Show this code to staff to pick it up.'
                : 'Save this code — staff will ask for it when you collect your order.'}
            </p>
          </div>
          <button
            type="button"
            onClick={copyCode}
            aria-label="Copy pickup code"
            className="shrink-0 inline-flex items-center gap-1 rounded-full border bg-card px-2.5 py-1 text-xs font-medium hover:border-primary hover:text-primary transition-colors tap-press"
          >
            {copied ? (<><CheckCircle2 className="size-3.5 text-success" /> Copied</>) : (<><Copy className="size-3.5" /> Copy</>)}
          </button>
        </div>

        <div className="mt-4 flex max-w-xs gap-2">
          {digits.map((d, i) => (
            <div
              key={i}
              className={`flex-1 aspect-[3/4] grid place-items-center rounded-xl font-mono font-bold text-3xl md:text-4xl tracking-tighter transition-all ${
                isReady
                  ? 'bg-primary text-primary-foreground shadow-lg shadow-primary/30'
                  : 'bg-card border-2 border-primary/20 text-primary'
              }`}
            >
              {d}
            </div>
          ))}
        </div>

        <div className="mt-3 flex items-center gap-2 text-[11px] text-muted-foreground">
          <ShieldCheck className="size-3.5 text-success shrink-0" />
          <span>Staff verify this code when they hand over your order.</span>
        </div>
      </CardContent>
    </Card>
  );
}

/* Confetti burst on DELIVERED — 24 colored pieces falling once */
function Confetti() {
  const colors = ['#f23e5c', '#ff7aa0', '#16a34a', '#3a73c1', '#c026d3'];
  const pieces = Array.from({ length: 24 }, (_, i) => ({
    i,
    left: Math.random() * 100,
    dx: (Math.random() - 0.5) * 240,
    delay: Math.random() * 300,
    color: colors[i % colors.length],
    rot: Math.random() * 360
  }));
  return (
    <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {pieces.map((p) => (
        <span
          key={p.i}
          className="confetti-piece"
          style={{
            left: `${p.left}%`,
            top: '-10vh',
            background: p.color,
            transform: `rotate(${p.rot}deg)`,
            animationDelay: `${p.delay}ms`,
            // @ts-expect-error CSS custom property
            '--dx': `${p.dx}px`
          }}
        />
      ))}
    </div>
  );
}

/**
 * Unpaid online order (PAYMENT_PENDING / PAYMENT_FAILED): the restaurant has not been sent the order
 * yet. "Pay now" mints a fresh gateway session (POST /api/orders/[id]/pay) and opens it; the order
 * moves to the kitchen only after the server verifies the capture.
 */
function PayNowCard({ order }: { order: any }) {
  const router = useRouter();
  const { busy, payNow } = usePayNow(order.id, order.branch?.name ?? brand.name);
  const failed = order.status === 'PAYMENT_FAILED';
  const state = orderPaymentState(order);
  const held = state === 'CONFIRMING'; // the bank has set the money aside, so a second payment would be a duplicate
  async function pay() {
    const href = await payNow();
    if (!href) return;
    if (href === `/orders/${order.id}`) router.refresh();
    else router.push(href);
  }
  const [cancelling, setCancelling] = useState(false);
  async function cancel() {
    if (!window.confirm('Cancel this order? Your coupon, wallet money and points come back at once.')) return;
    setCancelling(true);
    try {
      const r = await fetch(`/api/orders/${order.id}/cancel`, { method: 'POST' });
      if (r.ok) toast.success('Order cancelled');
      else toast.error(apiErrorMessage(await r.text().catch(() => '')));
      router.refresh();
    } catch {
      toast.error('Something went wrong. Please try again.');
    } finally {
      setCancelling(false);
    }
  }
  return (
    <Card className={`mb-6 ${failed ? 'border-destructive/30 bg-destructive/5' : 'border-warning/30 bg-warning/5'}`}>
      <CardContent className="p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="font-semibold">{held ? 'Waiting for confirmation' : failed ? 'Payment not completed' : state === 'UNCONFIRMED' ? 'No payment confirmed yet' : 'Waiting for your payment'}</h2>
          <p className="text-sm text-muted-foreground break-words">
            {failed && !held ? 'We haven’t received a payment for this order, so the restaurant hasn’t started on it.' : 'The restaurant gets this order as soon as your payment is confirmed.'}{' '}
            Already paid? Please don’t pay again.{' '}
            <Link href={`/checkout/payment-status?orderId=${encodeURIComponent(order.id)}`} className="inline-flex min-h-[44px] items-center font-medium text-primary underline sm:min-h-0">
              Check your payment
            </Link>
          </p>
        </div>
        {!held && (
          <div className="flex shrink-0 flex-col gap-2">
            <Button size="lg" className="w-full sm:w-auto" onClick={pay} disabled={busy || cancelling}>
              {busy ? 'Opening payment…' : `Pay now · ${exactMoney(Number(order.total))}`}
            </Button>
            {order.source !== 'PHONE' && (
              <Button variant="ghost" className="h-11 w-full sm:w-auto" onClick={cancel} disabled={busy || cancelling}>
                {cancelling ? 'Cancelling…' : 'Cancel this order'}
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
