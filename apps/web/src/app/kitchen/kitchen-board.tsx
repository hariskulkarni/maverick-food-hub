'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useSSE } from '@/hooks/use-sse';
import { useStaffSession } from '@/hooks/use-staff-session';
import { ChefHat, Package, Clock, Printer, BellRing, BellOff, RefreshCw, Wifi, WifiOff, UtensilsCrossed } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { OrderCard } from './order-card';
import { PrepExtend, PrepMinutes } from '@/components/orders/prep-time';
import { useKitchenSound } from '@/hooks/use-kitchen-sound';
import { useAutoPrint } from '@/hooks/use-auto-print';
import { usePrinters } from '@/hooks/use-printers';
import { PrintLink } from '@/components/printers/print-link';
import type { AutoPrint } from '@/lib/printers';
import { SoundToggle } from '@/components/sound-toggle';
import { KitchenAttentionBanner } from '@/components/kitchen-attention-banner';
import { completionAction, isCancelledStatus, needsRider, OWN_DELIVERY_CONFIRM } from '@/lib/order-actions';
import { playTone } from '@/lib/audio-cues';
import { parseKitchenSettings, type KitchenSettings } from '@/lib/kitchen-settings';

// Four-column board:
//   RECEIVED  → customer just placed it, needs Accept (kitchen or admin can)
//   ACCEPTED  → accepted but not yet started — Start preparing
//   PREPARING → in the kitchen — Mark ready
//   READY     → waiting for rider pickup
const COLUMNS = [
  { key: 'RECEIVED', title: 'New', icon: BellRing },
  { key: 'ACCEPTED', title: 'Accepted', icon: Clock },
  { key: 'PREPARING', title: 'Preparing', icon: ChefHat },
  { key: 'READY', title: 'Ready', icon: Package }
] as const;

// 'auto' keeps the four steps side by side. A number puts them one below the other,
// with up to that many orders in a row (fewer on a small screen).
const CARD_GRID = {
  2: 'sm:grid-cols-2',
  3: 'sm:grid-cols-2 md:grid-cols-3',
  4: 'sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4',
  5: 'sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5',
  6: 'sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6',
} as const;

const STANDARD = parseKitchenSettings(null);

// Stable, high-contrast accent palette. Each restaurant in the group is
// assigned one by its position in the `restaurants` list, so the same kitchen
// always reads the same colour across the board (cards + filter tab).
const ACCENT_PALETTE = ['#f23e5c', '#2563eb', '#16a34a', '#d97706', '#9333ea', '#0891b2', '#db2777', '#65a30d'];

export function KitchenBoard({
  branchId,
  channel,
  channels,
  multi = false,
  restaurants = [],
  initialSettings,
  initial,
  renderedAt
}: {
  branchId: string;
  channel?: string;
  channels?: string[];
  multi?: boolean;
  restaurants?: { id: string; name: string }[];
  /** Kitchen & KOT settings of each branch's restaurant, by branch id. */
  initialSettings: Record<string, KitchenSettings>;
  initial: any[];
  /** Server time of this render: the browser's first draw must use the same clock, or React error #418 follows. */
  renderedAt: number;
}) {
  const [orders, setOrders] = useState<any[]>(initial);
  const [settings, setSettings] = useState(initialSettings);
  // How the screen looks follows the selected restaurant; each order follows its own.
  const own = settings[branchId] ?? STANDARD;
  const settingsFor = (o?: { branchId?: string }) => settings[o?.branchId ?? ''] ?? own;
  const [now, setNow] = useState(renderedAt);
  // Orders nobody has accepted yet ring from the start, so a reload cannot silence them.
  const [unacked, setUnacked] = useState<Set<string>>(() => new Set(initial.filter((o: any) => o.status === 'RECEIVED').map((o: any) => o.id)));
  // Per-restaurant filter for the consolidated (umbrella) kitchen console.
  // 'all' shows every kitchen's orders; selecting a restaurant narrows the
  // board to just that kitchen. Only surfaced when the account spans >1.
  const [restFilter, setRestFilter] = useState<string>('all');

  // restaurantId → accent colour (stable by list position).
  const accentByRest = useMemo(() => {
    const m = new Map<string, string>();
    restaurants.forEach((r, i) => m.set(r.id, ACCENT_PALETTE[i % ACCENT_PALETTE.length]));
    return m;
  }, [restaurants]);

  // Live per-restaurant active-order counts (across all four columns), for the
  // filter tab badges.
  const countByRest = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of orders) {
      const id = o?._label?.restaurantId;
      if (id) m.set(id, (m.get(id) ?? 0) + 1);
    }
    return m;
  }, [orders]);

  // Orders shown after applying the restaurant filter.
  const visibleOrders = useMemo(
    () => (restFilter === 'all' ? orders : orders.filter((o) => o?._label?.restaurantId === restFilter)),
    [orders, restFilter]
  );

  const showRestaurantFilter = multi && restaurants.length > 1;
  // Snapshot safety net — tracks the last time we successfully pulled the
  // full order list from /api/kitchen/orders. The badge in the header turns
  // amber if the snapshot is older than 30s, which is the operator's hint
  // that real-time may be silently broken (sleep, nginx, network).
  const [lastSyncAt, setLastSyncAt] = useState<number>(renderedAt);
  const [refreshing, setRefreshing] = useState(false);
  // Suppresses the chime-on-new-order when the snapshot refresh introduces
  // an order that was already known to the server (e.g. tab returning from
  // sleep). Only true SSE-delivered events should ring the bell.
  const knownOrderIdsRef = useRef<Set<string>>(new Set(initial.map((o: any) => o.id)));

  // Status this screen itself last gave an order: its own live event must not ring here again.
  const handledHereRef = useRef<Map<string, string>>(new Map());

  const sound = useKitchenSound();
  const printers = usePrinters();
  const autoPrint = useAutoPrint(orders, printers);

  // 5s tick so the sync indicator updates in near-real time. (Card "Xm
  // ago" text is minute-resolution so this faster tick is functionally
  // a no-op for them.)
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 5_000); return () => clearInterval(t); }, []);

  // Request browser notification permission once on mount — works only after
  // a user gesture in most browsers, but no harm asking here; if it's denied
  // we fall back to the banner + chime alone.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  }, []);

  // Ring for every order that waits: at once when it arrives, then again and again
  // until it is accepted here, acknowledged, or gone (unless the setting is "once").
  const rungRef = useRef<Set<string>>(new Set());
  const waiting = [...unacked]
    .map((id) => ({ id, ring: settingsFor(orders.find((o) => o.id === id)).sounds }))
    .filter((w) => w.ring.newOrder.on);
  const waitingIds = waiting.map((w) => w.id).join();
  const ring = (waiting.find((w) => w.ring.newOrder.repeat !== 'once') ?? waiting[0])?.ring;
  const { tone, repeat } = ring?.newOrder ?? STANDARD.sounds.newOrder;
  const volume = ring?.volume ?? STANDARD.sounds.volume;
  const audible = sound.enabled && !sound.blocked;
  useEffect(() => {
    if (!audible || !waitingIds) return;
    const ids = waitingIds.split(',');
    if (ids.some((id) => !rungRef.current.has(id)) && playTone(tone, volume)) ids.forEach((id) => rungRef.current.add(id));
    if (repeat === 'once') return;
    const t = setInterval(() => playTone(tone, volume), repeat * 1000);
    return () => clearInterval(t);
  }, [audible, waitingIds, tone, volume, repeat]);

  // Dark or light, for the whole page while this board is open.
  const theme = own.screen.theme;
  useEffect(() => {
    const device = window.matchMedia('(prefers-color-scheme: dark)');
    const root = document.documentElement;
    const apply = () => root.classList.toggle('dark', theme === 'dark' || (theme === 'device' && device.matches));
    apply();
    device.addEventListener('change', apply);
    return () => { device.removeEventListener('change', apply); root.classList.remove('dark'); };
  }, [theme]);

  // The browser drops the lock whenever the page is hidden, so ask again each time it comes back.
  const keepAwake = own.screen.keepAwake;
  useEffect(() => {
    if (!keepAwake || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let off = false;
    const request = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (off) void next.release(); else lock = next;
      } catch { /* refused, for example on low battery */ }
    };
    void request();
    document.addEventListener('visibilitychange', request);
    return () => { off = true; document.removeEventListener('visibilitychange', request); void lock?.release(); };
  }, [keepAwake]);

  const reportPollStatus = useStaffSession();

  /**
   * Snapshot refresh — re-fetch the full order list and reconcile it with
   * local state. Called on a 15s interval, on tab-visible, and from the
   * manual Refresh button.
   *
   * If the snapshot surfaces orders we've never seen before, treat them as
   * new arrivals (chime + banner). This is what catches the case where SSE
   * silently dropped (laptop slept, nginx restarted) and a customer placed
   * an order while the kitchen tab was offline.
   *
   * If the snapshot is MISSING orders we have locally (someone else
   * accepted/delivered them in another tab or via admin), drop them too.
   */
  const refreshSnapshot = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
      const r = await fetch('/api/kitchen/orders', { cache: 'no-store' });
      reportPollStatus(r.status);
      if (!r.ok) return;
      const body = await r.json() as { at: string; orders: any[]; settings: Record<string, KitchenSettings> };
      if (body.settings) setSettings(body.settings);
      const serverIds = new Set<string>(body.orders.map((o) => o.id));
      // Detect arrivals — anything in the snapshot we haven't seen yet.
      const fresh = body.orders.filter((o) => !knownOrderIdsRef.current.has(o.id));
      setOrders(body.orders);
      // Track new ids — for unacked attention we only mark RECEIVED arrivals
      // (the kitchen cares about new customer orders to acknowledge; an
      // ACCEPTED-by-admin already-known order shouldn't re-trigger the bell).
      // Orders that left the board (cancelled, handed over) stop ringing.
      setUnacked((prev) => {
        const next = new Set([...prev].filter((id) => serverIds.has(id)));
        for (const o of fresh) {
          if (o.status === 'RECEIVED' || o.status === 'ACCEPTED') next.add(o.id);
        }
        return next.size === prev.size && [...next].every((id) => prev.has(id)) ? prev : next;
      });
      knownOrderIdsRef.current = serverIds;
      setLastSyncAt(Date.now());
    } catch {
      // Network blip — try again on the next tick.
    } finally {
      if (!silent) setRefreshing(false);
    }
  }, [reportPollStatus]);

  // Periodic snapshot — every 15s. Defends against any silent SSE failure
  // (nginx restart, laptop sleep, mobile data tower hand-off). The SSE
  // path stays the fast path; this is a cheap safety net.
  useEffect(() => {
    const id = setInterval(() => refreshSnapshot(true), 15_000);
    return () => clearInterval(id);
  }, [refreshSnapshot]);

  // Tab visibility — when the kitchen tab comes back to the foreground
  // after being hidden, refresh immediately. This is the single biggest
  // class of "orders disappeared" reports: laptop closed → SSE dies →
  // laptop opened → kitchen sees a stale view. Snap to live on focus.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshSnapshot(true);
    };
    const onFocus = () => refreshSnapshot(true);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    // Also refresh once on mount so a hard reload after a long stale tab
    // never serves the (already-stale) server-render alone.
    refreshSnapshot(true);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
    };
  }, [refreshSnapshot]);

  /** The two optional sounds. Each comes with a message, so nobody has to guess what it meant. */
  async function announce(e: { kind?: string; status?: string; orderId: string }) {
    if (e.kind !== 'status' || !e.status) return;
    const play = (key: 'cancelled' | 'riderArrived', s: KitchenSettings['sounds']) => { if (sound.enabled) playTone(s[key].tone, s.volume); };
    if (isCancelledStatus(e.status)) {
      const o = orders.find((x) => x.id === e.orderId); // only an order the kitchen has seen
      const s = settingsFor(o).sounds;
      if (!o || !s.cancelled.on || isCancelledStatus(handledHereRef.current.get(o.id) ?? '')) return;
      play('cancelled', s);
      toast.warning(`Order ${o.code} was cancelled. Stop cooking it.`, { duration: 60_000 });
    } else if (e.status === 'RIDER_REACHED_RESTAURANT' && Object.values(settings).some((s) => s.sounds.riderArrived.on)) {
      const r = await fetch(`/api/admin/orders/${e.orderId}`);
      if (!r.ok) return;
      const o = await r.json();
      const s = settingsFor(o).sounds;
      if (!s.riderArrived.on) return;
      play('riderArrived', s);
      toast.info(`The rider for order ${o.code} is here.`, { duration: 60_000 });
    }
  }

  useSSE(channel ?? `branch:${branchId}:orders`, {
    onMessage: async (e: any) => {
      if (!e.orderId) return;
      void announce(e);
      // Multi-restaurant: the per-order endpoint is single-branch scoped, so an
      // order from another restaurant in this account would 404. Reconcile via
      // the group-aware kitchen snapshot instead (it spans every branch).
      if (multi) { await refreshSnapshot(true); return; }
      const r = await fetch(`/api/admin/orders/${e.orderId}`);
      if (!r.ok) return;
      const o = await r.json();
      setOrders((prev) => {
        const without = prev.filter((x) => x.id !== o.id);
        // RECEIVED is included so the new-order column populates the instant
        // the customer places — admin no longer has to accept first.
        if (['RECEIVED', 'ACCEPTED', 'PREPARING', 'READY'].includes(o.status)) {
          return [...without, o].sort(
            (a, b) => new Date(a.acceptedAt ?? a.placedAt).getTime() - new Date(b.acceptedAt ?? b.placedAt).getTime()
          );
        }
        return without;
      });
      // Update known-ids so the snapshot refresh doesn't redundantly mark
      // this order as "new" 15s later and re-ring the bell.
      knownOrderIdsRef.current.add(o.id);
      setLastSyncAt(Date.now());
      // Attention trigger fires on the FIRST appearance of an order (kind
      // 'order:new', which is what placeOrder publishes) and on the manual
      // RECEIVED→ACCEPTED transition that arrives later. Track the id so we
      // can clear it on Acknowledge.
      if (handledHereRef.current.has(o.id)) return;
      if (e.kind === 'order:new' || (e.kind === 'status' && (e.status === 'ACCEPTED' || e.status === 'RECEIVED'))) {
        toast.info(`New order ${o.code}`);
        setUnacked((prev) => {
          const next = new Set(prev);
          next.add(o.id);
          return next;
        });
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          try {
            new Notification('New order — Kitchen', {
              body: `Order ${o.code} needs attention`,
              tag: `kitchen-${o.code}`,
              requireInteraction: true,
              silent: false
            });
          } catch {
            /* notification API can throw in some browsers/contexts */
          }
        }
      }
    }
  });

  // Multi-restaurant realtime: also subscribe to every OTHER branch channel
  // this account manages (besides the primary one useSSE already handles) so a
  // new order at any of them updates the board instantly. Any event reconciles
  // via the group-aware snapshot. The 15s poll remains the safety net.
  const secondaryChannels = useMemo(
    () => (channels ?? []).filter((c) => c !== `branch:${branchId}:orders`),
    [channels, branchId]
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

  function acknowledge() {
    setUnacked(new Set());
  }

  // Minutes chosen on a card before cooking starts; an untouched card uses the suggested ones.
  const [prepMin, setPrepMin] = useState<Record<string, number>>({});

  // One request per order at a time, so a double tap sends one.
  const [busy, setBusy] = useState<Set<string>>(new Set());
  async function once(id: string, run: () => Promise<void>) {
    if (busy.has(id)) return;
    setBusy((p) => new Set(p).add(id));
    try { await run(); } finally { setBusy((p) => { const n = new Set(p); n.delete(id); return n; }); }
  }

  const transition = (id: string, next: string, note?: string) => once(id, async () => {
    handledHereRef.current.set(id, next);
    const r = await fetch(`/api/admin/orders/${id}/transition`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: next, note, prepMinutes: prepMin[id] }) });
    if (!r.ok) {
      handledHereRef.current.delete(id);
      const err = await r.json().catch(() => null) as { error?: string } | null;
      toast.error(err?.error ?? 'Could not change order status');
      return;
    }
    // P2-17: apply the result locally so the card moves now, not on the next SSE/poll.
    const res = await r.json().catch(() => null) as { status?: string; estimatedReadyAt?: string | null; refund?: 'NONE' | 'STARTED' | 'REVIEW' } | null;
    if (res?.status) setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, status: res.status, estimatedReadyAt: res.estimatedReadyAt } : o)));
    setUnacked((prev) => new Set([...prev].filter((x) => x !== id)));
    if (res?.refund === 'STARTED') toast.success('Order rejected. The customer’s refund has started.');
    if (res?.refund === 'REVIEW') toast.warning('Order rejected. Flavrly will review the customer’s refund. No money has been sent back yet.');
  });

  // Single-tap "Food ready": idempotent + audited server-side; feeds the
  // FOOD_READY dispatch event and the prep-time stats.
  const foodReady = (o: { id: string; fulfillmentType?: string | null }) => once(o.id, async () => {
    const r = await fetch(`/api/admin/orders/${o.id}/food-ready`, { method: 'POST' });
    const body = await r.json().catch(() => ({} as { error?: string }));
    if (!r.ok) { toast.error(body.error ?? 'Could not mark food ready'); return; }
    setOrders((prev) => prev.map((x) => (x.id === o.id ? { ...x, status: 'READY', readyAt: new Date().toISOString() } : x)));
    toast.success(needsRider(o) ? 'Food ready — rider notified' : 'Food ready');
  });

  return (
    <>
      <KitchenAttentionBanner count={unacked.size} onAcknowledge={acknowledge} />
      {sound.enabled && sound.blocked && (
        <button
          type="button"
          onClick={() => { /* any tap unlocks it: see useKitchenSound */ }}
          className="mb-4 flex min-h-[56px] w-full items-center justify-center gap-3 rounded-xl bg-destructive px-4 py-3 text-lg font-bold text-destructive-foreground"
        >
          <BellOff className="size-6 shrink-0" aria-hidden /> Sound is off. Tap here to turn it on.
        </button>
      )}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <SyncIndicator lastSyncAt={lastSyncAt} now={now} onRefresh={() => refreshSnapshot(false)} refreshing={refreshing} />
        <div className="flex flex-wrap items-center gap-2">
          {autoPrint.saved.length > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm"><Printer className="size-4" aria-hidden /> Prints by itself: {autoPrint.saved.map((p) => p.name).join(', ')}</span>
          )}
          {(autoPrint.saved.length === 0 || autoPrint.mode !== 'off') && (
            <label className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm">
              <Printer className="size-4" aria-hidden />
              <span>Auto-print here</span>
              <select value={autoPrint.mode} onChange={(e) => autoPrint.setMode(e.target.value as AutoPrint)} className="bg-card font-medium">
                <option value="off">Off</option>
                <option value="new">New orders</option>
                <option value="accept">Accepted orders</option>
              </select>
            </label>
          )}
          {!own.sounds.newOrder.on && <span className="text-sm text-muted-foreground">New-order sound is off in Kitchen &amp; KOT settings.</span>}
          <SoundToggle enabled={sound.enabled} onToggle={sound.setEnabled} />
        </div>
      </div>

      {/* Per-restaurant filter tabs — classify the consolidated group board by
          kitchen. Each shows a live active-order count; colours match the card
          accents so an operator can tell kitchens apart at a glance. */}
      {showRestaurantFilter && (
        <div className="-mx-4 md:mx-0 mb-4 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-2 px-4 md:px-0">
            <FilterTab label="All" count={orders.length} active={restFilter === 'all'} onClick={() => setRestFilter('all')} />
            {restaurants.map((r) => (
              <FilterTab
                key={r.id}
                label={r.name}
                count={countByRest.get(r.id) ?? 0}
                color={accentByRest.get(r.id)}
                active={restFilter === r.id}
                onClick={() => setRestFilter(r.id)}
              />
            ))}
          </div>
        </div>
      )}

      <div className={own.screen.columns === 'auto' ? 'grid gap-4 md:grid-cols-2 lg:grid-cols-4' : 'space-y-6'}>
      {COLUMNS.map((col) => {
        const items = visibleOrders.filter((o) => o.status === col.key);
        return (
          <section key={col.key}>
            <header className="flex items-center gap-2 mb-3">
              <col.icon className="size-5 text-primary" />
              <h2 className="display text-lg font-semibold">{col.title}</h2>
              <Badge variant="muted">{items.length}</Badge>
            </header>
            <div className={own.screen.columns === 'auto' ? 'space-y-3' : cn('grid items-start gap-3', items.length > 0 && CARD_GRID[own.screen.columns])}>
              {items.length === 0 && <div className="rounded-xl border border-dashed bg-muted/30 p-6 text-center text-sm text-muted-foreground">No orders here.</div>}
              {items.map((o) => {
                const accent = o?._label?.restaurantId ? accentByRest.get(o._label.restaurantId) : undefined;
                return (
                  <OrderCard
                    key={o.id}
                    order={o}
                    now={now}
                    screen={settingsFor(o).screen}
                    isNew={o.status === 'RECEIVED' || unacked.has(o.id)}
                    accent={accent}
                    accentBorder={showRestaurantFilter}
                  >
                    <PrepMinutes order={o} value={prepMin[o.id]} onChange={(m) => setPrepMin((p) => ({ ...p, [o.id]: m }))} />
                    <PrepExtend order={o} now={now} onSaved={(estimatedReadyAt) => setOrders((prev) => prev.map((x) => (x.id === o.id ? { ...x, estimatedReadyAt } : x)))} />
                    {o.status === 'RECEIVED' && (
                      <>
                        <Button size="sm" disabled={busy.has(o.id)} onClick={() => transition(o.id, 'ACCEPTED')}>Accept order</Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy.has(o.id)}
                          onClick={() => { if (confirm(`Reject order ${o.code}? If the customer has paid, they are refunded.`)) transition(o.id, 'CANCELLED_BY_RESTAURANT', 'Rejected by restaurant'); }}
                        >
                          Reject
                        </Button>
                      </>
                    )}
                    {o.status === 'ACCEPTED' && <Button size="sm" disabled={busy.has(o.id)} onClick={() => transition(o.id, 'PREPARING')}>Start preparing</Button>}
                    {o.status === 'PREPARING' && (
                      <Button
                        size="lg"
                        className="w-full sm:w-auto bg-success text-success-foreground hover:bg-success/90"
                        disabled={busy.has(o.id)}
                        onClick={() => foodReady(o)}
                      >
                        <UtensilsCrossed className="size-4" /> Food ready
                      </Button>
                    )}
                    {completionAction(o) && (
                      <Button size="sm" disabled={busy.has(o.id)} onClick={() => { if (!needsRider(o) || confirm(OWN_DELIVERY_CONFIRM)) transition(o.id, completionAction(o)!.next); }}>{completionAction(o)!.label}</Button>
                    )}
                    <PrintLink printers={printers} order={o} purpose="kitchen" size="sm"><Printer className="size-4" /> KOT</PrintLink>
                  </OrderCard>
                );
              })}
            </div>
          </section>
        );
      })}
      </div>
    </>
  );
}

/** Per-restaurant filter pill for the consolidated group kitchen console. */
function FilterTab({
  label,
  count,
  color,
  active,
  onClick
}: {
  label: string;
  count: number;
  color?: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition-colors tap-press ${
        active
          ? 'bg-primary text-primary-foreground border-primary'
          : 'bg-card text-muted-foreground hover:text-foreground hover:border-primary/40'
      }`}
      style={active && color ? { backgroundColor: color, borderColor: color, color: '#fff' } : undefined}
    >
      {color && !active && <span className="size-2 rounded-full" style={{ backgroundColor: color }} aria-hidden />}
      <span className="max-w-[10rem] truncate">{label}</span>
      <span
        className={`inline-flex min-w-[1.25rem] justify-center rounded-full px-1.5 text-xs font-semibold ${
          active ? 'bg-white/25' : 'bg-muted text-foreground'
        }`}
      >
        {count}
      </span>
    </button>
  );
}

/**
 * Real-time-sync confidence pill. Reads green when we received a snapshot
 * or SSE event in the last 30s; amber when stale (something is wrong);
 * also offers a manual Refresh button so the operator can force a snapshot
 * if they suspect drift.
 */
function SyncIndicator({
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
