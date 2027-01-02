/** Counts on the tab bar. The screen or the alert service that knows a number sets it; 0 hides it. */
import type { BadgeKey } from './areas';
import { createStore } from './store';

export type { BadgeKey };

const store = createStore<Partial<Record<BadgeKey, number>>>({});

export const setBadge = (key: BadgeKey, count: number) => {
  if ((store.get()[key] ?? 0) !== count) store.set({ ...store.get(), [key]: count });
};
export const clearBadges = () => store.set({});
export const useBadges = store.useValue;
