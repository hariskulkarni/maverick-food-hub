/** Who the order is for, the order being typed in, and the server's answers about it. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { api, ApiError } from '@/lib/api';
import { emptyDraft, mobileDigits, quoteInput, type Caller, type Draft, type PhoneMenu, type PhoneRow, type Place, type Quote } from '@/lib/phone-order';
import { beforeSignOut, useSession } from '@/lib/session';
import { createStore } from '@/lib/store';
import { changed, useLoad } from '@/lib/use-load';

export const PHONE = '/api/admin/phone-orders';
/** Names the restaurant in every call, so an order never goes to one that was chosen meanwhile. */
export const phonePath = (restaurantId: string, path = '', more: Record<string, string> = {}) => `${PHONE}${path}?${new URLSearchParams({ ...more, restaurantId })}`;
export const phoneSend = <T>(restaurantId: string, path: string, body: object, o: { method?: 'POST' | 'PUT'; signal?: AbortSignal } = {}) =>
  api<T>(`${PHONE}${path}`, { method: o.method ?? 'POST', signal: o.signal, timeoutMs: 45_000, json: { ...body, restaurantId } }).then((r) => { if (path !== '/quote' && path !== '/caller') changed('phone', 'orders'); return r; });
export const said = (e: unknown) => (e instanceof ApiError ? e.message : 'Flavrly could not do this. Try again.');

export interface Taking {
  place: Place | null;
  /** An admin assistant works for many restaurants: name this one everywhere. */
  assistant: boolean;
  /** Screens of this area. */
  root: '/r/phone' | '/p/phone';
  load?: ReturnType<typeof useLoad<{ restaurants: Place[] }>>;
}
/** A restaurant admin takes orders for the open restaurant, an admin assistant for the one in the address (`r`). */
export function useTaking(): Taking {
  const { me } = useSession();
  const { r } = useLocalSearchParams<{ r?: string }>();
  const assistant = me?.role === 'ADMIN_ASSIST';
  const load = useLoad<{ restaurants: Place[] }>(assistant ? `${PHONE}/restaurants` : null);
  return assistant
    ? { place: load.data?.restaurants.find((x) => x.id === r) ?? null, assistant, root: '/p/phone', load }
    : { place: me?.restaurants.find((x) => x.id === me.activeRestaurantId) ?? null, assistant, root: '/r/phone' };
}

// ── The order being typed in ────────────────────────────────────────────────
interface Kept { user: string; restaurantId: string; draft: Draft; missing: string[] }
/** In memory only: it holds a customer's number and address. Leaving the screen during the call loses nothing. */
const kept = createStore<Kept | null>(null);
beforeSignOut.add(async () => kept.set(null));
export const keptFor = (user: string | undefined, restaurantId: string | undefined) => { const k = kept.get(); return k && k.user === user && k.restaurantId === restaurantId ? k : null; };
export const keepDraft = (user: string, restaurantId: string, draft: Draft, missing: string[] = []) => kept.set({ user, restaurantId, draft, missing });
export const dropDraft = () => kept.set(null);

export function useDraft(place: Place, assistant: boolean) {
  const { me } = useSession();
  const user = me?.id ?? '';
  // An assistant names the branch: a wrong kitchen is worse than one more tap.
  const first = place.branches.length === 1 || !assistant ? place.branches[0]?.id ?? '' : '';
  const [fresh] = useState(() => emptyDraft(first));
  kept.useValue();
  const now = keptFor(user, place.id);
  const draft = now && (now.draft.branchId === '' || place.branches.some((b) => b.id === now.draft.branchId)) ? now.draft : fresh;
  const change = useCallback((f: (d: Draft) => Draft) => {
    const k = keptFor(user, place.id);
    keepDraft(user, place.id, f(k?.draft ?? fresh), k?.missing);
  }, [user, place.id, fresh]);
  const setMissing = useCallback((missing: string[]) => { const k = keptFor(user, place.id); if (k) kept.set({ ...k, missing }); }, [user, place.id]);
  return { draft, change, missing: now?.missing ?? [], setMissing, restart: () => keepDraft(user, place.id, emptyDraft(draft.branchId)) };
}

// ── Answers of the server ───────────────────────────────────────────────────
/** One answer for one question; an answer to an older question never shows. */
function useAnswer<T>(key: string | null, ask: (signal: AbortSignal) => Promise<T>, waitMs = 0) {
  const [got, setGot] = useState<{ key: string; data: T } | null>(null);
  const [failed, setFailed] = useState<{ key: string; error: string } | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!key) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      ask(stop.signal).then(
        (data) => { if (!stop.signal.aborted) { setGot({ key, data }); setFailed(null); } },
        (e) => { if (!stop.signal.aborted) setFailed({ key, error: said(e) }); },
      );
    }, waitMs);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [key, tries]); // eslint-disable-line react-hooks/exhaustive-deps -- `key` holds everything that `ask` sends
  const error = failed && failed.key === key ? failed.error : null;
  const retry = useCallback(() => { setFailed(null); setTries((n) => n + 1); }, []);
  return { last: key ? got?.data ?? null : null, mine: got?.key === key ? got?.data ?? null : null, updating: !!key && got?.key !== key && !error, error, retry };
}

export interface QuoteState { /** The last price, kept on the screen while a newer one is on its way. */ quote: Quote | null; updating: boolean; error: string | null; retry: () => void }
/** The server's price for the draft, asked again a moment after each change. */
export function useQuote(restaurantId: string, draft: Draft): QuoteState {
  const input = useMemo(() => quoteInput(draft), [draft]);
  const a = useAnswer<Quote>(input && JSON.stringify(input), (signal) => phoneSend(restaurantId, '/quote', input!, { signal }), 300);
  return { quote: a.last, updating: a.updating, error: a.error, retry: a.retry };
}
/** What this restaurant knows about a complete number. The number travels in the body, never in the address. */
export function useCaller(restaurantId: string, phone: string) {
  const digits = mobileDigits(phone);
  const a = useAnswer<Caller>(digits, (signal) => phoneSend(restaurantId, '/caller', { phone: `+91${digits}` }, { signal }));
  return { caller: a.mine, looking: a.updating, error: a.error, retry: a.retry };
}
export const usePhoneMenu = (restaurantId: string, draft: Draft) =>
  useLoad<PhoneMenu>(draft.branchId ? phonePath(restaurantId, '/menu', { branchId: draft.branchId, ...(draft.scheduledFor ? { scheduledFor: draft.scheduledFor } : {}) }) : null);

/** Open phone orders and today's. Asked every 10 seconds as on the website: this also finds payments on texted pages. */
export const usePhoneOrders = (restaurantId: string | undefined) => useLoad<{ rows: PhoneRow[] }>(restaurantId ? phonePath(restaurantId) : null, { everyMs: 10_000, on: ['phone', 'orders'] });
