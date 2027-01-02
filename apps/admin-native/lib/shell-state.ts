/** What screens tell the shell around them: their quick actions, and what must not be covered. */
import { useEffect, useId } from 'react';
import { useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useIsFocused } from 'expo-router';
import type { IconName } from '@/components/ui';
import { createStore } from './store';

export interface QuickAction { icon: IconName; label: string; onPress: () => void }

/** At this width the menu stands beside the screen: a narrow rail, and the whole menu from `FULL`. */
const WIDE = 600;
const FULL = 1000;
export function useMenuPlace(): 'hidden' | 'rail' | 'full' {
  const { width } = useWindowDimensions();
  return width >= FULL ? 'full' : width >= WIDE ? 'rail' : 'hidden';
}

const menuOpen = createStore(false);
export const useMenuOpen = menuOpen.useValue;
export const openMenu = () => menuOpen.set(true);
export const closeMenu = () => menuOpen.set(false);

type Owned<T> = { owner: string; value: T } | null;
/** The value of the screen in front; a screen that leaves takes only its own value away. */
function useFront<T>(store: { get: () => Owned<T>; set: (v: Owned<T>) => void }, value: T) {
  const owner = useId();
  const front = useIsFocused();
  useEffect(() => {
    const now = store.get();
    if (front && !(now?.owner === owner && Object.is(now.value, value))) store.set({ owner, value });
  });
  useEffect(() => () => { if (store.get()?.owner === owner) store.set(null); }, [front, owner, store]);
}

const actions = createStore<Owned<QuickAction[] | null>>(null);
/**
 * The actions behind the floating button while this screen is in front. Without this hook the standard actions of the
 * role show. An empty list or `null` hides the button, for example while dishes are selected. A Screen with a `footer` hides it by itself.
 */
export const useQuickActions = (own: QuickAction[] | null) => useFront(actions, own);
/** `undefined`: the screen in front has none of its own. */
export const useFrontActions = () => { const a = actions.useValue(); return a ? a.value : undefined; };

const footer = createStore<Owned<boolean>>(null);
export const useFooterInFront = (on: boolean) => useFront(footer, on);
export const useHasFooter = () => !!footer.useValue()?.value;

const barHeight = createStore(0);
export const setBarHeight = barHeight.set;
export const useBarHeight = barHeight.useValue;

const small = createStore(false);
export const useSmallButton = small.useValue;
let last = 0;
/** Another screen: the button is whole again. */
export const resetQuickScroll = () => { last = 0; small.set(false); };
/** Put it on the `onScroll` of a FlashList, so the floating button shrinks on the way down. A Screen that scrolls does it by itself. */
export function onQuickScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
  const y = e.nativeEvent.contentOffset.y;
  if (y < 40) small.set(false);
  else if (Math.abs(y - last) > 12) small.set(y > last);
  else return;
  last = y;
}
/** Space that the floating button needs below the last item of a list. */
export const QUICK_SPACE = 96;
