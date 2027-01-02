/** How the screen of this tablet looks. 'restaurant' follows the kitchen settings that the restaurant made on the website. */
import * as SecureStore from 'expo-secure-store';
import type { TextSize, ThemeChoice } from './orders';
import { createStore } from './store';

export interface Prefs { theme: 'restaurant' | ThemeChoice; textSize: 'restaurant' | TextSize }
const KEY = 'screen_prefs';
function read(): Prefs {
  const first: Prefs = { theme: 'restaurant', textSize: 'restaurant' };
  try { return { ...first, ...JSON.parse(SecureStore.getItem(KEY) ?? '{}') }; } catch { return first; }
}
const prefs = createStore(read());
export const usePrefs = prefs.useValue;
export function setPrefs(change: Partial<Prefs>) {
  prefs.set({ ...prefs.get(), ...change });
  SecureStore.setItemAsync(KEY, JSON.stringify(prefs.get())).catch(() => {});
}

/** What the restaurant chose on the website, once the board has said so; kept, so the next start has the right colours at once. */
const LAST = 'screen_restaurant';
const restaurant = createStore(((): { theme: ThemeChoice; textSize: TextSize } => { try { return JSON.parse(SecureStore.getItem(LAST) ?? '') as { theme: ThemeChoice; textSize: TextSize }; } catch { return { theme: 'light', textSize: 'M' }; } })());
export function setRestaurantScreen({ theme, textSize }: { theme: ThemeChoice; textSize: TextSize }) {
  const now = restaurant.get();
  if (now.theme === theme && now.textSize === textSize) return;
  restaurant.set({ theme, textSize });
  SecureStore.setItemAsync(LAST, JSON.stringify({ theme, textSize })).catch(() => {});
}
export function useTabletTheme(): ThemeChoice { const own = prefs.useValue().theme, theirs = restaurant.useValue().theme; return own === 'restaurant' ? theirs : own; }
export function useTextSize(): TextSize { const own = prefs.useValue().textSize, theirs = restaurant.useValue().textSize; return own === 'restaurant' ? theirs : own; }
