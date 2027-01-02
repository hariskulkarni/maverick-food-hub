/**
 * usePoolWatcher — reads the pool every 10 s while the rider is online and the app is open, and gives the
 * new orders to the pop-up one at a time. What counts as new is shared with the background
 * (lib/order-watch.ts), so an order that already rang on the locked phone does not pop up again. The first
 * look after going online only learns what is there. A failed read is skipped; the screens show API errors.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { api, type PoolOrder } from './api';
import { notePool } from './order-watch';

const POLL_MS = 10_000;

export interface PoolWatcher {
  /** The brand-new pool order to popup (or null when nothing pending). */
  newOrder: PoolOrder | null;
  /** Clear `newOrder` once the popup has been dismissed or viewed. */
  ack: () => void;
}

let look: (() => void) | null = null;
/** A push said there is a new order: look at once. False when nobody watches, so the push must speak for itself. */
export function lookAtPoolNow(): boolean {
  look?.();
  return !!look;
}

/** @param enabled the rider is signed in and online; false also closes a pop-up that is open. */
export function usePoolWatcher(enabled: boolean): PoolWatcher {
  const [newOrder, setNewOrder] = useState<PoolOrder | null>(null);
  const queue = useRef<PoolOrder[]>([]);
  const ack = useCallback(() => setNewOrder(queue.current.shift() ?? null), []);

  useEffect(() => {
    if (!enabled) return;
    let over = false;
    const tick = async () => {
      if (AppState.currentState !== 'active') return; // then the background does it
      const fresh = await api.pool().then(notePool).catch(() => []);
      if (over || fresh.length === 0) return;
      queue.current.push(...fresh);
      setNewOrder((current) => current ?? queue.current.shift() ?? null);
    };
    look = () => void tick();
    look();
    const id = setInterval(() => void tick(), POLL_MS);
    return () => {
      over = true;
      look = null;
      clearInterval(id);
      queue.current = [];
      setNewOrder(null);
    };
  }, [enabled]);

  return { newOrder, ack };
}
