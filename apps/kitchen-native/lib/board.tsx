/** The live board: asks the server every 10 seconds and whenever the alarm hears something, and sends what the kitchen does. */
import { createContext, useCallback, useContext, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { useNetInfo } from '@react-native-community/netinfo';
import * as alarm from '@/modules/kitchen-alarm';
import { useFeedback } from '@/components/ui';
import { api, ApiError, saidBy } from './api';
import { clock } from './format';
import { isCancelled, needsRider, STATUS, ticketKey, type Order, type Snapshot } from './orders';
import type { Tone } from './tone';

const EVERY_MS = 10_000;
/** Older than this, the board says so. */
export const STALE_MS = 30_000;
/** "Food ready" and "collected" cannot be taken back on the server, so they wait this long before they are sent. */
export const HOLD_MS = 4000;

/** News that stays until somebody has seen it. */
export interface Notice { id: string; tone: Tone; icon: 'close-circle' | 'bicycle' | 'create'; text: string; order: Order }
interface Board {
  /** Null until the first answer. */
  data: Snapshot | null;
  at: number;
  error: ApiError | null;
  reload: () => Promise<void>;
  /** Orders with a request on its way. */
  busy: ReadonlySet<string>;
  /** Steps that are sent in a moment and can still be taken back. */
  held: ReadonlyMap<string, 'ready' | 'complete'>;
  undo: (id: string) => void;
  notices: Notice[];
  seen: (id: string) => void;
  accept: (o: Order, minutes?: number) => void;
  start: (o: Order, minutes?: number) => void;
  hold: (o: Order, step: 'ready' | 'complete') => void;
  more: (o: Order, minutes: 5 | 10) => void;
  refuse: (o: Order, reason: string) => Promise<boolean>;
}
const Ctx = createContext<Board | null>(null);
/** Only for screens below BoardProvider. */
export const useBoard = (): Board => useContext(Ctx)!;

const transition = (id: string, status: string, more: { note?: string; prepMinutes?: number } = {}) =>
  api<{ status: string; estimatedReadyAt: string | null; refund: 'NONE' | 'STARTED' | 'REVIEW' }>(`/api/admin/orders/${id}/transition`, { json: { status, ...more } });

export function BoardProvider({ children }: { children: ReactNode }) {
  const { toast } = useFeedback();
  const [data, setData] = useState<Snapshot | null>(null);
  const [at, setAt] = useState(0);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [held, setHeld] = useState<ReadonlyMap<string, 'ready' | 'complete'>>(new Map());
  const [notices, setNotices] = useState<Notice[]>([]);
  /** The last answer of the server, for comparing the next one with it. */
  const known = useRef<Order[] | null>(null);
  /** Goes up with every step taken here: an answer that was asked for before it is old. */
  const steps = useRef(0);
  const loading = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  /** Orders that this tablet itself finished or refused: no news about them. */
  const mine = useRef(new Set<string>());
  const arrived = useRef(new Set<string>());
  const notify = useCallback((n: Notice) => setNotices((all) => (all.some((x) => x.id === n.id) ? all : [n, ...all].slice(0, 5))), []);

  /** What became of orders that left the board without this tablet, and riders who stand at the counter. */
  const followUp = useCallback(async (gone: string[]) => {
    const { orders } = await api<{ orders: Order[] }>('/api/app/kitchen/recent').catch(() => ({ orders: [] as Order[] }));
    for (const o of orders) {
      if (gone.includes(o.id) && !mine.current.has(o.id) && isCancelled(o.status)) {
        const cooking = !!o.acceptedAt;
        const text = cooking ? `Order ${o.code} was cancelled. Stop cooking it.` : o.status === 'CANCELLED_BY_RESTAURANT' ? `Order ${o.code} was refused on another screen.` : `Order ${o.code} was cancelled before it was accepted.`;
        notify({ id: `${o.id}-cancelled`, tone: cooking ? 'danger' : 'info', icon: 'close-circle', text, order: o });
      }
      if (o.status === 'RIDER_REACHED_RESTAURANT' && !arrived.current.has(o.id)) {
        arrived.current.add(o.id);
        notify({ id: `${o.id}-rider`, tone: 'info', icon: 'bicycle', text: `The rider for order ${o.code} is here.`, order: o });
      }
    }
  }, [notify]);

  const reload = useCallback(async (): Promise<void> => {
    if (loading.current) { again.current = true; return loading.current; }
    const run = async () => {
      do {
        again.current = false;
        const before = steps.current;
        try {
          const next = await api<Snapshot>('/api/kitchen/orders', { timeoutMs: 15_000 });
          if (before !== steps.current) { again.current = true; continue; }
          const old = known.current;
          known.current = next.orders;
          setData(next);
          setAt(Date.now());
          setError(null);
          if (old) {
            const gone = old.filter((o) => !next.orders.some((n) => n.id === o.id)).map((o) => o.id);
            if (gone.length) void followUp(gone);
            for (const n of next.orders) {
              const o = old.find((x) => x.id === n.id);
              if (o && ticketKey(o) !== ticketKey(n)) notify({ id: `${n.id}-${ticketKey(n)}`, tone: 'warning', icon: 'create', text: `Order ${n.code} was changed. Read it again.`, order: n });
              // Steps of this tablet are in `old` already.
              if (o?.estimatedReadyAt && n.estimatedReadyAt && o.status === n.status && o.estimatedReadyAt !== n.estimatedReadyAt) notify({ id: `${n.id}-${n.estimatedReadyAt}`, tone: 'info', icon: 'create', text: `Order ${n.code}: the ready time is now ${clock(n.estimatedReadyAt)}.`, order: n });
            }
          }
        } catch (e) {
          setError(e instanceof ApiError ? e : new ApiError(0, String(e)));
        }
      } while (again.current);
    };
    loading.current = run().finally(() => { loading.current = null; });
    return loading.current;
  }, [followUp, notify]);

  const online = useNetInfo().isConnected !== false;
  const { waiting, ringing } = alarm.useAlarmState();
  useEffect(() => { void reload(); }, [reload, online, waiting, ringing]);
  useEffect(() => { if (ringing === 'riderArrived') void followUp([]); }, [ringing, followUp]);
  useEffect(() => {
    const timer = setInterval(() => { if (AppState.currentState === 'active') void reload(); }, EVERY_MS);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void reload(); });
    return () => { clearInterval(timer); sub.remove(); };
  }, [reload]);

  // ── Steps ─────────────────────────────────────────────────────────────────
  const sending = useRef(new Set<string>());
  /** One request per order at a time, so a double tap sends one. True when the server accepted it. */
  const once = useCallback(async (o: Order, run: () => Promise<Partial<Order> | null>): Promise<boolean> => {
    if (sending.current.has(o.id)) return false;
    sending.current.add(o.id);
    setBusy(new Set(sending.current));
    let ok = false;
    try {
      const change = await run();
      ok = true;
      steps.current++;
      const apply = (all: Order[]) => (change ? all.map((x) => (x.id === o.id ? { ...x, ...change } : x)) : all.filter((x) => x.id !== o.id));
      if (known.current) known.current = apply(known.current);
      setData((d) => d && { ...d, orders: apply(d.orders) });
      alarm.refresh();
    } catch (e) {
      mine.current.delete(o.id);
      // Refused although the button was there: most often another tablet was faster. Say what happened.
      const now = e instanceof ApiError && [400, 403, 404, 409].includes(e.status) ? await api<Order>(`/api/admin/orders/${o.id}`).catch(() => null) : null;
      if (now && now.status !== o.status) toast(`Order ${o.code} was changed on another screen. It is now: ${STATUS[now.status] ?? now.status}`, 'info');
      else toast(`Order ${o.code}: ${saidBy(e)}`, 'danger');
      alarm.refresh();
    } finally {
      sending.current.delete(o.id);
      setBusy(new Set(sending.current));
    }
    void reload();
    return ok;
  }, [reload, toast]);

  const accept = useCallback((o: Order, minutes?: number) => void once(o, async () => {
    const sent = Date.now();
    const r = await transition(o.id, 'ACCEPTED', { prepMinutes: minutes });
    // The server answers the same way when it was accepted before: then the ready time is not the one chosen here.
    const first = !minutes || !r.estimatedReadyAt || Math.abs(Date.parse(r.estimatedReadyAt) - sent - minutes * 60_000) < 120_000;
    if (first) toast(`Order ${o.code} accepted`);
    else toast(`Order ${o.code} was already accepted on another screen. Ready by ${clock(r.estimatedReadyAt!)}`, 'info');
    return { status: r.status, estimatedReadyAt: r.estimatedReadyAt, acceptedAt: new Date(sent).toISOString() };
  }), [once, toast]);

  const start = useCallback((o: Order, minutes?: number) => void once(o, async () => {
    const r = await transition(o.id, 'PREPARING', { prepMinutes: minutes });
    toast(`Order ${o.code}: preparing`);
    return { status: r.status, estimatedReadyAt: r.estimatedReadyAt };
  }), [once, toast]);

  const more = useCallback((o: Order, minutes: 5 | 10) => void once(o, async () => {
    const r = await api<{ estimatedReadyAt: string }>(`/api/admin/orders/${o.id}/prep-time`, { json: { addMinutes: minutes } });
    toast(`Order ${o.code}: the customer now sees ${clock(r.estimatedReadyAt)}`);
    return r;
  }), [once, toast]);

  const refuse = useCallback((o: Order, reason: string) => {
    mine.current.add(o.id);
    return once(o, async () => {
      const r = await transition(o.id, 'CANCELLED_BY_RESTAURANT', { note: reason });
      if (r.refund === 'REVIEW') toast(`Order ${o.code} refused. Flavrly will review the customer’s refund. No money has been sent back yet.`, 'info');
      else toast(r.refund === 'STARTED' ? `Order ${o.code} refused. The customer’s refund has started.` : `Order ${o.code} refused`);
      return null;
    });
  }, [once, toast]);

  const send = useCallback((o: Order, step: 'ready' | 'complete') => void once(o, async () => {
    if (step === 'ready') {
      const r = await api<{ alreadyReady: boolean; status: string }>(`/api/admin/orders/${o.id}/food-ready`, { method: 'POST' });
      if (r.alreadyReady) toast(`Order ${o.code} was already ready on another screen`, 'info');
      else toast(needsRider(o) ? `Order ${o.code} is ready. The rider is told.` : `Order ${o.code} is ready`);
      return { status: r.status };
    }
    mine.current.add(o.id);
    await transition(o.id, 'DELIVERED');
    toast(`Order ${o.code} finished`);
    return null;
  }), [once, toast]);

  const waitingSteps = useRef(new Map<string, { order: Order; step: 'ready' | 'complete'; timer: ReturnType<typeof setTimeout> }>());
  const drop = useCallback((id: string) => {
    const w = waitingSteps.current.get(id);
    if (!w) return null;
    clearTimeout(w.timer);
    waitingSteps.current.delete(id);
    setHeld(new Map([...waitingSteps.current].map(([k, v]) => [k, v.step])));
    return w;
  }, []);
  const hold = useCallback((o: Order, step: 'ready' | 'complete') => {
    if (waitingSteps.current.has(o.id) || sending.current.has(o.id)) return;
    waitingSteps.current.set(o.id, { order: o, step, timer: setTimeout(() => { if (drop(o.id)) send(o, step); }, HOLD_MS) });
    setHeld(new Map([...waitingSteps.current].map(([k, v]) => [k, v.step])));
  }, [drop, send]);
  const flush = useEffectEvent(() => { for (const id of [...waitingSteps.current.keys()]) { const w = drop(id); if (w) send(w.order, w.step); } });
  // Timers stand still behind other apps: what was tapped goes out at once.
  useEffect(() => { const sub = AppState.addEventListener('change', (s) => { if (s !== 'active') flush(); }); return () => { sub.remove(); flush(); }; }, []);

  const undo = useCallback((id: string) => { const w = drop(id); if (w) toast(`Taken back. Nothing was sent for order ${w.order.code}.`, 'info'); }, [drop, toast]);
  const seen = useCallback((id: string) => setNotices((all) => all.filter((n) => n.id !== id)), []);

  const value = useMemo<Board>(() => ({ data, at, error, reload, busy, held, undo, notices, seen, accept, start, hold, more, refuse }),
    [data, at, error, reload, busy, held, undo, notices, seen, accept, start, hold, more, refuse]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
