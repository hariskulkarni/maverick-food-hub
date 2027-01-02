import { useEffect } from 'react';
import { View } from 'react-native';
import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Tap, Txt, type IconName } from '@/components/ui';
import { areasFor, type Area } from '@/lib/areas';
import { setBadge, useBadges } from '@/lib/badges';
import { t } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { setBarHeight, useMenuPlace } from '@/lib/shell-state';
import { radius, space, TOUCH, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

const file = (a: Area) => a.to.slice(3); // "/r/home" is home.tsx

/** Keeps the two counts right on every tab, from the short list that the order watch asks for too. */
function useCounts() {
  const { me } = useSession();
  const restaurant = me?.role === 'ADMIN';
  const reviewer = !!me?.can.includes('approvals:review');
  const { data } = useLoad<{ waiting: { orders: number; approvals: number } }>(restaurant || reviewer ? '/api/app/admin/alerts?waiting=1' : null, { everyMs: 30_000, on: restaurant ? 'orders' : 'approvals' });
  useEffect(() => {
    // A website from before this app version sends no numbers.
    const key = restaurant ? 'orders' : 'approvals';
    if (data?.waiting) setBadge(key, data.waiting[key]);
  }, [data, restaurant]);
}

/** At the bottom on an upright phone. On a wide screen the rail beside the page does this. */
export function AppTabs() {
  const { c } = useTheme();
  const { me } = useSession();
  const tabs = me ? areasFor(me).filter((a) => a.tab) : [];
  useCounts();
  const bottom = useMenuPlace() === 'hidden';
  return (
    <Tabs tabBar={(p) => (bottom ? <Bar {...p} tabs={tabs} /> : null)} screenOptions={{ headerShown: false, animation: 'fade', sceneStyle: { backgroundColor: c.bg } }}>
      {tabs.map((a) => <Tabs.Screen key={a.id} name={file(a)} options={{ title: a.tab }} />)}
    </Tabs>
  );
}

function Bar({ state, emitter, navigateToTab, tabs }: BottomTabBarProps & { tabs: Area[] }) {
  const { c } = useTheme();
  const inset = useSafeAreaInsets();
  return (
    <View accessibilityRole="tablist" onLayout={(e) => setBarHeight(e.nativeEvent.layout.height)}
      style={{ flexDirection: 'row', backgroundColor: c.card, borderTopWidth: 1, borderTopColor: c.border, paddingTop: space.xs, paddingBottom: inset.bottom + space.xs, paddingHorizontal: space.xs }}>
      {tabs.map((a) => {
        const index = state.routes.findIndex((r) => r.name === file(a));
        const route = state.routes[index];
        if (!route) return null;
        const on = state.index === index;
        return (
          <TabButton key={a.id} area={a} on={on} grow onPress={() => {
            const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!on && !e.defaultPrevented) navigateToTab(route.key);
          }} />
        );
      })}
    </View>
  );
}

export function TabButton({ area, on, grow, onPress }: { area: Area; on: boolean; grow?: boolean; onPress: () => void }) {
  const { c } = useTheme();
  const badges = useBadges();
  const label = area.tab ?? area.title;
  const count = area.badge ? badges[area.badge] ?? 0 : 0;
  return (
    <Tap feel="select" onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={count ? `${t(label)}, ${count}` : label}
      style={{ flex: grow ? 1 : undefined, minWidth: TOUCH, minHeight: 60, paddingVertical: space.xs, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: radius.md }}>
      {/* The key: Android draws square corners when a colour comes to a view that had none. */}
      <View key={on ? 'on' : 'off'} style={{ paddingHorizontal: space.lg, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: on ? c.primarySoft : 'transparent' }}>
        <Ionicons name={on ? filled(area.icon) : area.icon} size={22} color={on ? c.onPrimarySoft : c.muted} />
        {count > 0 && <View style={{ position: 'absolute', top: -3, right: 2 }}><Count n={count} /></View>}
      </View>
      <Txt v="small" color={on ? 'onPrimarySoft' : 'muted'} numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ fontSize: 12, lineHeight: 17 }}>{label}</Txt>
    </Tap>
  );
}

export const filled = (icon: IconName) => icon.replace('-outline', '') as IconName;

export function Count({ n }: { n: number }) {
  const { c } = useTheme();
  return (
    <View style={{ minWidth: 18, paddingHorizontal: 5, borderRadius: 9, backgroundColor: c.primary, alignItems: 'center' }}>
      <Txt v="small" color="onPrimary" num maxFontSizeMultiplier={1.1} style={{ fontSize: 11, lineHeight: 18 }}>{n > 99 ? '99+' : n}</Txt>
    </View>
  );
}
