import { useSyncExternalStore } from 'react';

/** One value that code outside React can set and components can read. */
export function createStore<T>(value: T) {
  const listeners = new Set<() => void>();
  const get = () => value;
  return {
    get,
    set(next: T) {
      if (Object.is(next, value)) return;
      value = next;
      listeners.forEach((l) => l());
    },
    use: () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, get),
  };
}
