'use client';
import { istDayKey, istTodayKey } from '@/lib/ist';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { OrderStatusBadge } from '@/components/order-status-badge';
import { PhoneBadge } from '@/components/phone-orders/phone-badge';
import { useSSE } from '@/hooks/use-sse';
import { useStaffSession } from '@/hooks/use-staff-session';
import { PAYMENT_STATE_LABEL, exactMoney, moneyNeverArrived, orderPaymentState } from '@/lib/checkout-helpers';
import { fmtDate, stepStatus } from '@/lib/utils';
import { Printer, X, Check, Bike, RefreshCw, Wifi, WifiOff, Gift, UtensilsCrossed } from 'lucide-react';
import { toast } from 'sonner';
import { reportApiError } from '@/lib/api-error';
import { CancelOrderDialog } from './cancel-order-dialog';
import { completionAction, hasRider, isCancelledStatus, needsRider, OWN_DELIVERY_CONFIRM } from '@/lib/order-actions';
import { ACTIVE_BOARD_STATUSES } from '@/server/staff-orders';
import { itemLabel } from '@/lib/kot';
import { usePrinters } from '@/hooks/use-printers';
import { PrintLink } from '@/components/printers/print-link';
import { useNotificationSound } from '@/hooks/use-notification-sound';
import { SoundToggle } from '@/components/sound-toggle';
import { PrepExtend, PrepMinutes } from '@/components/orders/prep-time';
import { TestBadge } from '@/components/test-mode';
// AssignRiderDialog removed — riders self-claim from the platform pool now.

type Order = any;

export const FILTERS = [
  { key: 'ACTIVE', label: 'Active', match: (o: any) => (ACTIVE_BOARD_STATUSES as string[]).includes(o.status) },
  { key: 'all', label: 'All' },
  { key: 'PENDING', label: 'Pending', match: (o: any) => o.status === 'RECEIVED' },
  { key: 'PREPARING', label: 'Preparing', match: (o: any) => ['ACCEPTED', 'PREPARING', 'READY'].includes(o.status) },
  { key: 'OUT', label: 'Out for delivery', match: (o: any) => stepStatus(o.status) === 'OUT_FOR_DELIVERY' },
  { key: 'COMPLETED', label: 'Completed', match: (o: any) => o.status === 'DELIVERED' },
  { key: 'CANCELLED', label: 'Cancelled', match: (o: any) => isCancelledStatus(o.status) },
  { key: 'COD', label: 'COD', match: (o: any) => o.paymentMethod === 'COD' },
  { key: 'ONLINE', label: 'Online paid', match: (o: any) => orderPaymentState(o) === 'PAID' },
  { key: 'UNPAID', label: 'Payment not received', match: (o: any) => moneyNeverArrived(o) }
] as const;

const PAGE_SIZE = 20;

type PendingAlert = { orderId: string; code: string };

type RestaurantOption = { id: string; name: string; isParent: boolean };

export function OrdersBoard({
  branchId,
  channel,
  channels,
  isGroup = false,
  restaurantOptions = [],
  initial,
  renderedAt
}: {
  branchId: string;
  /** Primary channel to subscribe to (the active restaurant's branch). */
  channel?: string;
  /** Every branch channel across the restaurants this account manages — the
   *  board subscribes to all of them so an order shows up regardless of which
   *  restaurant it was placed at. */
  channels?: string[];
  /** True when the account manages more than one restaurant (show labels/filter). */
  isGroup?: boolean;
  /** Restaurants for the per-restaurant filter (empty when single-restaurant). */
  restaurantOptions?: RestaurantOption[];
  initial: Order[];
  /** Server time of this render: the browser's first draw must use the same clock, or React error #418 follows. */
  renderedAt: number;
}) {
  const [orders, setOrders] = useState<Order[]>(initial);
  const [filter, setFilter] = useState<string>('ACTIVE');
  // Presentation-only: how many filtered cards are rendered (Show more adds 20).
  const [visible, setVisible] = useState<number>(PAGE_SIZE);
  // Per-restaurant filter for group mode: 'all' or a restaurantId.
  const [restaurantFilter, setRestaurantFilter] = useState<string>('all');
  // Fall back to the legacy branch channel when no channel prop is passed.
  const printers = usePrinters();
  const activeChannel = channel ?? `branch:${branchId}:orders`;
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [cancelling, setCancelling] = useState<{ id: string; code: string } | null>(null);
  const [alerts, setAlerts] = useState<PendingAlert[]>(() => initial.filter((o) => o.status === 'RECEIVED').map((o) => ({ orderId: o.id, code: o.code })));
  // Sync safety net — tracks last successful pull from /api/admin/orders/snapshot.
  // Triggers the amber "Synced Xs ago" pill in the header when stale.
  const [lastSyncAt, setLastSyncAt] = useState<number>(renderedAt);
  const [nowTick, setNowTick] = useState<number>(renderedAt);
  const [refreshing, setRefreshing] = useState(false);
  // Known-ids: orders we've already surfaced through SSE or a prior snapshot,
  // so the periodic snapshot doesn't re-fire the chime for already-known
  // orders. Both SSE and snapshot paths add to this set.
  const knownOrderIdsRef = useRef<Set<string>>(new Set(initial.map((o) => o.id)));

  // Admin gets a single soft chime per new order — kitchen owns the looping
  // attention loop. Pref is persisted by the hook under `notif-sound-admin.mp3`.
  const chime = useNotificationSound('/sounds/admin.mp3', { loop: false });

  // Request browser notification permission once on mount.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  }, []);

  const fireAlert = useCallback((code: string) => {
    chime.play();
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification('New order', { body: `Order ${code} just came in`, tag: `order-${code}` });
      } catch {
        /* notification API can throw in some browsers/contexts */
      }
    }
  }, [chime.play]);

  // Re-fire the alert every 30s for any order still pending acknowledgement
  // AND still in RECEIVED status.
  useEffect(() => {
    if (alerts.length === 0) return;
    const t = setInterval(() => {
      // Drop alerts for orders that have already been accepted / moved on.
      setAlerts((prev) => prev.filter((a) => {
        const o = orders.find((x) => x.id === a.orderId);
        return o ? o.status === 'RECEIVED' : true;
      }));
      for (const a of alerts) {
        const o = orders.find((x) => x.id === a.orderId);
        if (!o || o.status === 'RECEIVED') fireAlert(a.code);
      }
    }, 30_000);
    return () => clearInterval(t);
  }, [alerts, orders, fireAlert]);

  const reportPollStatus = useStaffSession();

  /**
   * Snapshot refresh — re-fetch the full order list and reconcile state.
   * Same safety-net pattern as the kitchen board: defends against SSE
   * silently dropping (laptop sleep, nginx restart, network blip). Fires
   * the chime ONLY for orders we hadn't seen before, so the snapshot poll
   * never double-rings on already-known orders.
   */
  const refreshSnapshot = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
      const r = await fetch('/api/admin/orders/snapshot', { cache: 'no-store' });
      reportPollStatus(r.status);
      if (!r.ok) return;
      const body = await r.json() as { at: string; orders: Order[] };
      const fresh = body.orders.filter((o: Order) => !knownOrderIdsRef.current.has(o.id));
      setOrders(body.orders);
      if (fresh.length > 0) {
        // Surface arrivals discovered via snapshot (vs SSE). Only RECEIVED
        // qualifies for the persistent alert banner — already-accepted
        // orders shouldn't pop the admin's attention loop.
        for (const o of fresh) {
          if (o.status === 'RECEIVED') {
            fireAlert(o.code);
            setAlerts((prev) =>
              prev.some((a) => a.orderId === o.id)
                ? prev
                : [...prev, { orderId: o.id, code: o.code }]
            );
          }
        }
      }
      knownOrderIdsRef.current = new Set(body.orders.map((o: Order) => o.id));
      setLastSyncAt(Date.now());
    } catch {
      /* swallow — try again on the next tick */
    } finally {
      if (!silent) setRefreshing(false);
    }
  }, [reportPollStatus, fireAlert]);

  // Periodic snapshot — every 15s. Safety net for any silent SSE failure.
  useEffect(() => {
    const id = setInterval(() => refreshSnapshot(true), 15_000);
    return () => clearInterval(id);
  }, [refreshSnapshot]);

  // Tab visibility — refresh the instant admin returns to the foreground.
  // Defends against the #1 "orders disappeared" report: tab was hidden /
  // laptop was asleep / browser killed the EventSource silently.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshSnapshot(true);
    };
    const onFocus = () => refreshSnapshot(true);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    // Also do a snapshot on mount so a hard reload after a long stale tab
    // never serves the SSR result alone.
    refreshSnapshot(true);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
    };
  }, [refreshSnapshot]);

  // Tick every 5s so the sync-indicator pill updates in near-real time.
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 5_000);
    return () => clearInterval(id);
  }, []);

  useSSE(activeChannel, {
    onMessage: async (e: any) => {
      if (!e.orderId) return;
      // Group channel events span multiple branches. The per-order endpoint is
      // single-branch scoped, so for the group board we reconcile via the
      // group-aware snapshot endpoint instead (same safety-net pattern as the
      // poll). It also surfaces the chime + alert for genuinely new orders.
      if (isGroup) {
        // refreshSnapshot detects orders we haven't seen and fires the chime +
        // alert for any RECEIVED arrival, so no duplicate alerting needed here.
        await refreshSnapshot(true);
        return;
      }
      // Solo / single-branch: refetch just the affected order (unchanged path).
      const r = await fetch(`/api/admin/orders/${e.orderId}?board=admin`);
      if (!r.ok) return;
      const updated = await r.json();
      setOrders((prev) => {
        const idx = prev.findIndex((o) => o.id === updated.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = updated;
          return next;
        }
        return [updated, ...prev];
      });
      // Mark known + bump sync so the indicator stays green even when SSE
      // is doing all the work and snapshots aren't strictly needed.
      knownOrderIdsRef.current.add(updated.id);
      setLastSyncAt(Date.now());
      if (e.kind === 'order:new') {
        toast.info(`New order ${updated.code}`);
        fireAlert(updated.code);
        setAlerts((prev) => prev.some((a) => a.orderId === updated.id) ? prev : [...prev, { orderId: updated.id, code: updated.code }]);
      }
    }
  });

  // Multi-restaurant realtime: subscribe to EVERY other branch channel (besides
  // the primary one useSSE already handles) so an order placed at any restaurant
  // this account manages updates the board instantly. On any event we reconcile
  // via the group-aware snapshot (the per-order endpoint is single-branch
  // scoped). The 15s poll above remains the ultimate safety net.
  const secondaryChannels = useMemo(
    () => (channels ?? []).filter((c) => c !== (channel ?? `branch:${branchId}:orders`)),
    [channels, channel, branchId]
  );
  useEffect(() => {
    if (secondaryChannels.length === 0) return;
    if (typeof EventSource === 'undefined') return;
    const sources = secondaryChannels.map((c) => {
      const es = new EventSource(`/api/events?channel=${encodeURIComponent(c)}`);
      es.onmessage = () => { refreshSnapshot(true); };
      return es;
    });
    return () => { for (const es of sources) { try { es.close(); } catch {} } };
  }, [secondaryChannels, refreshSnapshot]);

  // If an alerted order is accepted (or otherwise leaves RECEIVED), auto-clear its banner.
  useEffect(() => {
    setAlerts((prev) => prev.filter((a) => {
      const o = orders.find((x) => x.id === a.orderId);
      return !o || o.status === 'RECEIVED';
    }));
  }, [orders]);

  function dismissAlert(orderId: string) {
    setAlerts((prev) => prev.filter((a) => a.orderId !== orderId));
  }

  const filtered = useMemo(() => {
    let list = orders;
    // Per-restaurant filter (group mode only): match the order's source label.
    if (isGroup && restaurantFilter !== 'all') {
      list = list.filter((o) => o._label?.restaurantId === restaurantFilter);
    }
    const f = FILTERS.find((x) => x.key === filter);
    if (!f || filter === 'all') return list;
    return list.filter((o) => (f as any).match(o));
  }, [orders, filter, restaurantFilter, isGroup]);

  // Minutes chosen on a card before cooking starts; an untouched card uses the suggested ones.
  const [prepMin, setPrepMin] = useState<Record<string, number>>({});

  async function transition(id: string, next: string, opts: { note?: string } = {}) {
    if (busy[id]) return; // guard against rapid double-clicks
    setBusy((b) => ({ ...b, [id]: true }));
    try {
      const r = await fetch(`/api/admin/orders/${id}/transition`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: next, note: opts.note, prepMinutes: prepMin[id] }) });
      if (!r.ok) { await reportApiError(r, 'Could not change order status'); return; }
      // Apply the server's result immediately (don't wait for SSE/polling).
      const res = await r.json().catch(() => null) as { status?: string; estimatedReadyAt?: string | null; refund?: 'NONE' | 'STARTED' | 'REVIEW' } | null;
      if (res?.status) setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, status: res.status, estimatedReadyAt: res.estimatedReadyAt } : o)));
      if (res?.refund === 'STARTED') toast.success('Order cancelled. The customer’s refund has started.');
      if (res?.refund === 'REVIEW') toast.warning('Order cancelled. Flavrly will review the customer’s refund. No money has been sent back yet.');
    } finally {
      setBusy((b) => ({ ...b, [id]: false }));
    }
  }

  // Single-tap "Food ready" (idempotent + audited server-side; feeds dispatch telemetry).
  async function foodReady(id: string) {
    if (busy[id]) return;
    setBusy((b) => ({ ...b, [id]: true }));
    try {
      const r = await fetch(`/api/admin/orders/${id}/food-ready`, { method: 'POST' });
      if (!r.ok) await reportApiError(r, 'Could not mark food ready');
    } finally {
      setBusy((b) => ({ ...b, [id]: false }));
    }
  }

  // Remove the free gift from an order (only allowed RECEIVED/ACCEPTED — the
  // API enforces this too). Snapshot polling reconciles the line list shortly
  // after; we optimistically clear it so the badge disappears immediately.
  async function removeFreebie(id: string) {
    if (busy[id]) return;
    if (!confirm('Remove the free gift from this order?')) return;
    setBusy((b) => ({ ...b, [id]: true }));
    try {
      const r = await fetch(`/api/admin/orders/${id}/freebie`, { method: 'DELETE' });
      if (!r.ok) { await reportApiError(r, 'Could not remove gift'); return; }
      setOrders((prev) => prev.map((o) =>
        o.id === id
          ? { ...o, freebieRuleId: null, items: (o.items ?? []).filter((i: any) => !i.isFreebie) }
          : o
      ));
      toast.success('Gift removed');
    } finally {
      setBusy((b) => ({ ...b, [id]: false }));
    }
  }

  return (
    <>
      {alerts.length > 0 && (
        // `-mx-6` matches the desktop content padding so the alert strip
        // bleeds to the panel edge. On phones the content is `px-4` and the
        // AdminShell already has its own sticky top bar at z-30 — collapse
        // the negative margin and drop our z below 30 so we sit beneath
        // the hamburger header instead of overlapping it.
        <div className="sticky top-0 z-20 -mx-4 md:-mx-6 mb-2 space-y-1">
          {alerts.map((a) => (
            <div
              key={a.orderId}
              className="flex items-center justify-between gap-3 bg-destructive px-4 md:px-6 py-2.5 md:py-3 text-destructive-foreground shadow-lg animate-[pulse_1s_ease-in-out_infinite]"
              role="alert"
              aria-live="assertive"
            >
              <div className="font-semibold truncate text-sm md:text-base">NEW ORDER · {a.code} — please review</div>
              <Button size="sm" variant="secondary" onClick={() => dismissAlert(a.orderId)} className="shrink-0">Acknowledge</Button>
            </div>
          ))}
        </div>
      )}

      {isGroup && restaurantOptions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Restaurant:</span>
          <button
            onClick={() => { setRestaurantFilter('all'); setVisible(PAGE_SIZE); }}
            className={`min-h-[44px] rounded-full border px-3 py-1.5 text-sm ${restaurantFilter === 'all' ? 'border-primary bg-primary/10 text-primary' : 'hover:bg-accent'}`}
          >
            All
          </button>
          {restaurantOptions.map((r) => (
            <button
              key={r.id}
              onClick={() => { setRestaurantFilter(r.id); setVisible(PAGE_SIZE); }}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm ${restaurantFilter === r.id ? 'border-primary bg-primary/10 text-primary' : 'hover:bg-accent'}`}
            >
              {r.name}
              {r.isParent && (
                <span className="rounded bg-primary/15 px-1 text-[10px] font-semibold uppercase tracking-wide text-primary">HQ</span>
              )}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => { setFilter(f.key); setVisible(PAGE_SIZE); }}
            className={`min-h-[44px] rounded-full border px-3 py-1.5 text-sm ${filter === f.key ? 'border-primary bg-primary/10 text-primary' : 'hover:bg-accent'}`}
          >
            {f.label}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-2">
          <AdminSyncIndicator lastSyncAt={lastSyncAt} now={nowTick} onRefresh={() => refreshSnapshot(false)} refreshing={refreshing} />
          <SoundToggle enabled={chime.enabled} onToggle={chime.setEnabled} />
        </div>
      </div>

      <div className="max-h-[70vh] overflow-y-auto overscroll-contain grid gap-3 pr-1">
        {filtered.length === 0 && (
          <div className="rounded-xl border border-dashed bg-muted/30 p-10 text-center text-muted-foreground">No orders match this filter.</div>
        )}
        {filtered.slice(0, visible).map((o) => (
          <Card key={o.id}>
            <CardContent className="p-5 grid gap-4 md:grid-cols-[minmax(18rem,1fr)_auto] items-start">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/admin/orders/${o.id}`} className="font-semibold hover:text-primary">{o.code}</Link>
                  <TestBadge code={o.code} />
                  {isGroup && o._label && <RestaurantLabel label={o._label} />}
                  <OrderStatusBadge status={o.status} />
                  <FulfillmentPill type={o.fulfillmentType} />
                  {o.source === 'PHONE' && <PhoneBadge />}
                  {freebieItem(o) && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-success/40 bg-success/10 px-2 py-0.5 text-[11px] font-medium text-success">
                      <Gift className="size-3" /> Free: {freebieItem(o)!.name}
                    </span>
                  )}
                  {o.scheduledFor && (
                    <span className="rounded-full border bg-muted px-2 py-0.5 text-[11px] font-medium">🕒 {fmtSlot(o.scheduledFor)}</span>
                  )}
                  {o.fulfillmentType === 'PICKUP' && o.pickupCode && (
                    <span className="rounded-full border bg-muted px-2 py-0.5 text-[11px] font-mono font-medium">Code {o.pickupCode}</span>
                  )}
                  <span className="text-xs text-muted-foreground">{fmtDate(o.placedAt)}</span>
                </div>
                <div className="text-sm">{o.customer.name ?? o.customer.phone} · {o.address ? `${o.address.line1}, ${o.address.city}` : (o.fulfillmentType === 'PICKUP' ? 'Self-pickup' : o.fulfillmentType === 'DINE_IN' ? 'Dine-in' : 'No address')}</div>
                <div className="text-sm text-muted-foreground">{o.items.map((i: any) => `${i.quantity}× ${itemLabel(i)}${i.notes ? ` — “${i.notes}”` : ''}`).join(', ')}</div>
                {o.customerNotes && <p className="rounded bg-warning/10 p-2 text-sm text-warning" translate="no">⚠ {o.customerNotes}</p>}
                <div className="text-sm">
                  Total <span className="font-semibold">{exactMoney(Number(o.total))}</span> · {PAYMENT_STATE_LABEL[orderPaymentState(o)]}
                  {o.assignment?.rider && <> · Rider: {o.assignment.rider.user.name}</>}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <PrepMinutes order={o} value={prepMin[o.id]} onChange={(m) => setPrepMin((p) => ({ ...p, [o.id]: m }))} />
                <PrepExtend order={o} now={nowTick} onSaved={(estimatedReadyAt) => setOrders((prev) => prev.map((x) => (x.id === o.id ? { ...x, estimatedReadyAt } : x)))} />
                {o.status === 'RECEIVED' && (
                  <>
                    <Button size="sm" disabled={busy[o.id]} onClick={() => transition(o.id, 'ACCEPTED')}><Check className="size-4" /> Accept</Button>
                    <Button size="sm" variant="outline" disabled={busy[o.id]} onClick={() => { if (confirm(`Reject order ${o.code}? If the customer has paid, they are refunded.`)) transition(o.id, 'CANCELLED_BY_RESTAURANT', { note: 'Rejected by restaurant' }); }}>
                      <X className="size-4" /> Reject
                    </Button>
                  </>
                )}
                {o.status === 'ACCEPTED' && <Button size="sm" disabled={busy[o.id]} onClick={() => transition(o.id, 'PREPARING')}>Start preparing</Button>}
                {['RECEIVED', 'ACCEPTED'].includes(o.status) && freebieItem(o) && (
                  <Button size="sm" variant="outline" disabled={busy[o.id]} onClick={() => removeFreebie(o.id)}>
                    <Gift className="size-4" /> Remove gift
                  </Button>
                )}
                {o.status === 'PREPARING' && (
                  <Button size="sm" className="bg-success text-success-foreground hover:bg-success/90" disabled={busy[o.id]} onClick={() => foodReady(o.id)}>
                    <UtensilsCrossed className="size-4" /> {needsRider(o) ? 'Food ready — call rider' : 'Food ready'}
                  </Button>
                )}
                {completionAction(o) && (
                  <Button size="sm" disabled={busy[o.id]} onClick={() => { if (!needsRider(o) || confirm(OWN_DELIVERY_CONFIRM)) transition(o.id, completionAction(o)!.next); }}>
                    <Check className="size-4" /> {completionAction(o)!.label}
                  </Button>
                )}
                {o.status === 'READY' && needsRider(o) && !hasRider(o) && (
                  <span className="inline-flex items-center gap-2 rounded-md bg-warning/10 px-3 py-1.5 text-xs text-warning font-medium">
                    <Bike className="size-3.5" /> Waiting for a rider to pick this up
                  </span>
                )}
                {o.status === 'READY' && needsRider(o) && hasRider(o) && (
                  <span className="inline-flex items-center gap-2 rounded-md bg-success/10 px-3 py-1.5 text-xs text-success font-medium">
                    <Bike className="size-3.5" /> {o.assignment.rider?.user?.name ?? 'Rider'} {o.assignment.status === 'PICKED_UP' ? 'picked it up' : o.assignment.status === 'ACCEPTED' ? 'is coming to collect it' : 'was asked and has not accepted yet'}
                  </span>
                )}
                {(['ACCEPTED', 'PREPARING'].includes(o.status) || (o.status === 'READY' && !hasRider(o))) && (
                  <Button size="sm" variant="outline" disabled={busy[o.id]} onClick={() => setCancelling({ id: o.id, code: o.code })}>
                    <X className="size-4" /> Cancel order
                  </Button>
                )}
                {!moneyNeverArrived(o) && (
                  <PrintLink printers={printers} order={o} purpose="kitchen" size="sm"><Printer className="size-4" /> KOT</PrintLink>
                )}
                {!moneyNeverArrived(o) && (
                  <PrintLink printers={printers} order={o} purpose="bill" size="sm"><Printer className="size-4" /> Invoice</PrintLink>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {filtered.length > visible && (
        <div className="flex justify-center">
          <Button variant="outline" className="min-h-[44px]" onClick={() => setVisible((v) => v + PAGE_SIZE)}>
            Show {Math.min(PAGE_SIZE, filtered.length - visible)} more
          </Button>
        </div>
      )}

      {cancelling && (
        <CancelOrderDialog
          code={cancelling.code}
          onClose={() => setCancelling(null)}
          onCancelOrder={(note) => { setCancelling(null); transition(cancelling.id, 'CANCELLED_BY_RESTAURANT', { note }); }}
        />
      )}
    </>
  );
}

/**
 * Per-order source-restaurant badge for the group board. Shows the restaurant
 * name; the parent's own ("HQ") orders get a subtle distinguishing badge so the
 * group operator can tell at a glance which restaurant an order belongs to.
 */
function RestaurantLabel({ label }: { label: { restaurantName: string; isParent: boolean } }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
        label.isParent ? 'border-primary/40 bg-primary/10 text-primary' : 'bg-muted'
      }`}
      title={label.isParent ? `${label.restaurantName} (parent / HQ)` : label.restaurantName}
    >
      {label.restaurantName}
      {label.isParent && (
        <span className="rounded bg-primary/20 px-1 text-[9px] font-semibold uppercase tracking-wide">HQ</span>
      )}
    </span>
  );
}

/** The free-gift line on an order (an OrderItem flagged isFreebie), or null. */
function freebieItem(o: any): { name: string } | null {
  return (o.items ?? []).find((i: any) => i.isFreebie) ?? null;
}

/** Fulfillment type pill for the admin order card. */
function FulfillmentPill({ type }: { type?: string | null }) {
  const map: Record<string, string> = {
    DELIVERY: '🛵 Delivery',
    PICKUP: '🥡 Pickup',
    DINE_IN: '🍽️ Dine-in'
  };
  return <span className="rounded-full border bg-muted px-2 py-0.5 text-[11px] font-medium">{map[type ?? 'DELIVERY'] ?? '🛵 Delivery'}</span>;
}

/** Short scheduled-slot label, e.g. "Scheduled 7:30 PM". */
function fmtSlot(iso: string): string {
  const sameDay = istDayKey(new Date(iso)) === istTodayKey();
  const time = fmtDate(iso, { hour: 'numeric', minute: '2-digit' });
  return sameDay ? `Scheduled ${time}` : `Scheduled ${fmtDate(iso, { day: 'numeric', month: 'short' })} ${time}`;
}

/**
 * Real-time sync confidence pill for the admin orders board. Green "Live"
 * if the last snapshot/SSE update was within 30s; amber "Synced Xs ago"
 * with a WifiOff icon otherwise. Includes a manual Refresh button.
 */
function AdminSyncIndicator({
  lastSyncAt,
  now,
  onRefresh,
  refreshing,
}: {
  lastSyncAt: number;
  now: number;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const seconds = Math.max(0, Math.floor((now - lastSyncAt) / 1000));
  const stale = seconds > 30;
  return (
    <div className="flex items-center gap-2">
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
          stale
            ? 'border-warning/40 bg-warning/10 text-warning'
            : 'border-success/40 bg-success/10 text-success'
        }`}
        title={stale ? 'Real-time sync may be delayed' : 'Live'}
      >
        {stale ? <WifiOff className="size-3" /> : <Wifi className="size-3" />}
        {stale ? `Synced ${seconds}s ago` : 'Live'}
      </span>
      <Button
        size="sm"
        variant="outline"
        onClick={onRefresh}
        disabled={refreshing}
        className="h-7 px-2 text-xs"
        title="Force refresh"
      >
        <RefreshCw className={`size-3 ${refreshing ? 'animate-spin' : ''}`} />
        <span className="ml-1">Refresh</span>
      </Button>
    </div>
  );
}
