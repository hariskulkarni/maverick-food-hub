import { useState } from 'react';
import { ScrollView, View, type ViewStyle } from 'react-native';
import { usePathname } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { IconButton, SearchField, Tap, Txt, useFeedback } from '@/components/ui';
import { areaOf, areasFor, GROUPS, pinned, readPins, searchAreas, togglePin, type Area, type GroupId } from '@/lib/areas';
import { useBadges } from '@/lib/badges';
import { haptic } from '@/lib/haptics';
import { t } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { closeMenu, openMenu } from '@/lib/shell-state';
import { radius, space, TOUCH, useTheme } from '@/lib/theme';
import { useGo } from './go';
import { RestaurantSheet } from './restaurant-sheet';
import { Count, filled, TabButton } from './tabs';

const pinKey = (user: string) => `menu_pins_${user.replace(/[^\w.-]/g, '')}`;
const savedPins = (user: string) => { try { return readPins(SecureStore.getItem(pinKey(user))); } catch { return []; } };

/** The whole menu: who and where, search, favourites, and every area this account may open. */
export function SideMenu({ docked }: { docked?: boolean }) {
  const { c } = useTheme();
  const inset = useSafeAreaInsets();
  const { me } = useSession();
  const { toast } = useFeedback();
  const path = usePathname();
  const go = useGo();
  const [q, setQ] = useState('');
  const [pins, setPins] = useState(() => (me ? savedPins(me.id) : []));
  const [sheet, setSheet] = useState(false);
  if (!me) return null;

  const areas = areasFor(me);
  const here = areaOf(path, areas)?.id;
  const found = searchAreas(areas, q, t);
  const active = me.restaurants.find((r) => r.id === me.activeRestaurantId);
  const several = me.restaurants.length > 1;

  const place: ViewStyle = { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, borderRadius: radius.md, backgroundColor: c.sunken };
  const restaurant = (
    <>
      <Ionicons name="storefront" size={20} color={c.primary} />
      <Txt v="strong" translate="no" numberOfLines={2} style={{ flex: 1 }}>{active?.name}</Txt>
      {several && <Ionicons name="swap-horizontal" size={20} color={c.muted} />}
    </>
  );

  const open = (a: Area) => { closeMenu(); setQ(''); go(a.to); };
  const pin = (a: Area) => {
    const next = togglePin(pins, a.id);
    haptic.longPress();
    setPins(next);
    SecureStore.setItemAsync(pinKey(me.id), JSON.stringify(next)).catch(() => {});
    toast(next.includes(a.id) ? 'Added to your favourites' : 'Removed from your favourites', 'info');
  };
  const line = (a: Area) => <Line key={a.id} area={a} on={a.id === here} pin={pins.includes(a.id)} onPress={() => open(a)} onHold={() => pin(a)} />;
  const part = (title: string, list: Area[]) => list.length > 0 && (
    <View key={title} style={{ gap: 2 }}>
      <Txt v="small" color="muted" accessibilityRole="header" style={{ paddingHorizontal: space.md, paddingBottom: space.xs }}>{title}</Txt>
      {list.map(line)}
    </View>
  );
  const favourites = pinned(areas, pins);

  return (
    <View style={{ flex: 1, backgroundColor: c.card, paddingTop: inset.top }}>
      <View style={{ padding: space.lg, gap: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
            <Txt v="heading" color="onPrimarySoft" translate="no" maxFontSizeMultiplier={1.2}>{(me.name ?? me.email ?? '?').trim().slice(0, 1).toUpperCase()}</Txt>
          </View>
          <View style={{ flex: 1 }}>
            <Txt v="strong" translate="no" numberOfLines={1}>{me.name ?? me.email}</Txt>
            {me.name && me.email ? <Txt v="small" color="muted" translate="no" numberOfLines={1}>{me.email}</Txt> : null}
          </View>
          {!docked && <IconButton icon="close" label="Close the menu" onPress={closeMenu} />}
        </View>
        {active && (several
          ? <Tap onPress={() => setSheet(true)} accessibilityLabel={active.name} accessibilityHint="Choose another restaurant" style={place}>{restaurant}</Tap>
          : <View style={place}>{restaurant}</View>)}
        <SearchField value={q} onChangeText={setQ} placeholder="Search the menu" />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.sm, gap: space.lg, paddingBottom: inset.bottom + space.xl }}>
        {q.trim()
          ? found.length ? <View style={{ gap: 2 }}>{found.map(line)}</View> : <Txt color="muted" accessibilityLiveRegion="polite" style={{ padding: space.lg, textAlign: 'center' }}>Nothing with this name</Txt>
          : (
            <>
              {part('Favourites', favourites)}
              {(Object.keys(GROUPS) as GroupId[]).map((g) => part(GROUPS[g], areas.filter((a) => a.group === g)))}
              {favourites.length === 0 && <Txt v="small" color="muted" style={{ paddingHorizontal: space.md }}>Press and hold an entry to keep it at the top.</Txt>}
            </>
          )}
      </ScrollView>
      <RestaurantSheet open={sheet} onClose={() => setSheet(false)} />
    </View>
  );
}

function Line({ area, on, pin, onPress, onHold }: { area: Area; on: boolean; pin: boolean; onPress: () => void; onHold: () => void }) {
  const { c } = useTheme();
  const badges = useBadges();
  const count = area.badge ? badges[area.badge] ?? 0 : 0;
  return (
    <Tap feel="select" onPress={onPress} onLongPress={onHold} accessibilityState={{ selected: on }} accessibilityLabel={count ? `${t(area.title)}, ${count}` : area.title}
      accessibilityHint={pin ? 'Hold to remove it from your favourites' : 'Hold to add it to your favourites'}
      style={{ minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.md, backgroundColor: on ? c.primarySoft : 'transparent' }}>
      <Ionicons name={on ? filled(area.icon) : area.icon} size={22} color={on ? c.onPrimarySoft : c.muted} />
      <Txt v={on ? 'strong' : 'body'} color={on ? 'onPrimarySoft' : 'text'} style={{ flex: 1 }}>{area.title}</Txt>
      {count > 0 && <Count n={count} />}
      {pin && <Ionicons name="star" size={15} color={c.muted} />}
    </Tap>
  );
}

/** Beside the page on a phone that lies down and on a small tablet: the daily screens, and the button to the whole menu. */
export function Rail() {
  const { c } = useTheme();
  const inset = useSafeAreaInsets();
  const { me } = useSession();
  const path = usePathname();
  const go = useGo();
  if (!me) return null;
  const areas = areasFor(me);
  const here = areaOf(path, areas)?.id;
  return (
    <View style={{ width: 96, backgroundColor: c.card, borderRightWidth: 1, borderRightColor: c.border }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, gap: space.xs, paddingTop: inset.top + space.sm, paddingBottom: inset.bottom + space.sm, paddingHorizontal: space.xs }}>
        <View style={{ alignItems: 'center' }}><IconButton icon="menu" label="Open the menu" onPress={openMenu} /></View>
        <View accessibilityRole="tablist" style={{ gap: space.xs }}>
          {areas.filter((a) => a.tab).map((a) => <TabButton key={a.id} area={a} on={a.id === here} onPress={() => go(a.to)} />)}
        </View>
      </ScrollView>
    </View>
  );
}
