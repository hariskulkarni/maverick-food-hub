/**
 * Loud order alerts (modules/order-alarm, Android). An order assigned to the rider rings until the rider
 * opens, answers or silences it; a new order in the pool rings once. Fed by the background location task, by
 * arriving pushes and by the requests the open screens make anyway.
 */
import { AppState } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { API_BASE, type Assignment, type PoolOrder } from './api';
import { delivering, foodReadyNow, freshInPool, waiting, type AlarmStatus } from './order-watch-core';
import type { Refused, SoundChoice, SoundEvent } from './sounds';
import { readCache, writeCache } from './training-cache';

interface OrderAlarm {
  setLang(lang: string): void;
  choices(): SoundChoice[];
  choose(event: SoundEvent, sound: string, level: number, vibration: number): void;
  reset(): void;
  /** Copies the sound into the app and chooses it, or says why not. */
  addSound(event: SoundEvent, uri: string, name: string): Promise<Refused | null>;
  pickPhoneSound(title: string): Promise<{ uri: string; name: string } | null>;
  play(event: SoundEvent): void;
  stop(): void;
  plays(): boolean;
  setWaiting(list: { id: string; code: string; orderId: string }[]): string[];
  silence(opened: string | null): void;
  clear(): void;
  pool(orderIds: string[]): void;
  foodReady(assignmentId: string, code: string): void;
  test(): void;
  status(): AlarmStatus;
  openSetting(name: string): void;
}
/** Null on iPhone and in an app built before this part. */
export const alarm = requireOptionalNativeModule<OrderAlarm>('OrderAlarm');

const KNOWN_KEY = 'pool_known';
/** Grows when the rider goes off duty: an answer that was asked for before that must not ring. */
let duty = 0;
let orderStates: Record<string, string> | null = null;

/** A fresh list from the server. Gives back the orders that ring. */
export function noteAssignments(list: Assignment[]): string[] {
  try {
    const rings = alarm?.setWaiting(waiting(list)) ?? [];
    const food = foodReadyNow(orderStates, list);
    orderStates = food.known;
    for (const a of food.ready) alarm?.foodReady(a.id, a.order.code);
    return list.filter((a) => rings.includes(a.id)).map((a) => a.orderId);
  } catch {
    return [];
  }
}

let chain: Promise<unknown> = Promise.resolve();
/** Remembers the pool and gives back the orders nobody has shown this rider yet. */
export function notePool(pool: PoolOrder[]): Promise<PoolOrder[]> {
  const asked = duty;
  const next = chain.then(async () => {
    const { fresh, known } = freshInPool((await readCache<string[] | null>(KNOWN_KEY))?.data ?? null, pool);
    if (asked !== duty) return [];
    writeCache(KNOWN_KEY, known);
    return fresh;
  });
  chain = next.catch(() => {});
  return next;
}

/** The rider has this order on the screen. */
export function silenceOrder(assignmentId: string) {
  try {
    alarm?.silence(assignmentId);
  } catch {
    // The alarm must never break a screen.
  }
}

/** Offline or signed out: nothing rings, and the next look at the pool is a first look. */
export function clearWork() {
  duty += 1;
  orderStates = null;
  writeCache(KNOWN_KEY, null);
  try {
    alarm?.clear();
  } catch {
    // Nothing to clear.
  }
}

const EVERY_MS = 25_000;
const WAIT_MS = 10_000;
let lastAt = 0;
let running: Promise<string[]> | null = null;

async function look(token: string): Promise<string[]> {
  const asked = duty;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), WAIT_MS);
  // Not lib/api.ts: a refused answer here must not sign the rider out from the background.
  const get = async <T>(path: string): Promise<T[] | null> => {
    const res = await fetch(`${API_BASE}${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: stop.signal });
    const body: unknown = res.ok ? await res.json() : null;
    return Array.isArray(body) ? body : null;
  };
  try {
    const assignments = await get<Assignment>('/api/rider/assignments');
    if (!assignments || asked !== duty) return [];
    const rings = noteAssignments(assignments);
    // With the app open its own pop-up shows the pool (lib/use-pool-watcher.ts). Android plays one alert at a
    // time: a pool alert would end the alarm of an assigned order, so the pool waits for the next look.
    if (AppState.currentState !== 'active' && rings.length === 0) {
      const pool = await get<PoolOrder>('/api/rider/pool');
      const fresh = pool ? await notePool(pool) : [];
      if (fresh.length > 0 && !delivering(assignments) && asked === duty) alarm?.pool(fresh.map((o) => o.orderId));
    }
    return rings;
  } catch {
    return []; // no signal: the next look comes soon
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Asks the server for work and rings. `now`: a push just said there is some; otherwise at most every 25 s.
 * Gives back the orders that ring. Never throws.
 */
export function checkForWork(token: string | null, now = false): Promise<string[]> {
  if (!alarm || !token) return Promise.resolve([]);
  if (running) return running;
  if (!now && Date.now() - lastAt < EVERY_MS) return Promise.resolve([]);
  lastAt = Date.now();
  running = look(token).finally(() => {
    running = null;
  });
  return running;
}
