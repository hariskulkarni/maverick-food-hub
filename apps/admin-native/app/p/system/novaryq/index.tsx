import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { Head, Wrap } from '@/components/people/parts';
import { useDebounced, useKept } from '@/components/platform/hooks';
import { onQuickScroll, QUICK_SPACE } from '@/components/shell';
import { HEALTH, SYNC } from '@/components/system/novaryq';
import { Badge, Button, Card, Chips, Empty, Screen, SearchField, StatTile, Txt, type IconName } from '@/components/ui';
import { dayClock } from '@/lib/format';
import { space, useTheme, type Tone } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Row {
  id: string; name: string; slug: string; status: string; city: string | null; state: string; health: string; menuMaster: boolean; branchesLinked: number; branchesTotal: number; itemsLinked: number;
  sent: number; sent24h: number; failed: number; dead: number; lastWebhookAt: string | null; lastError: string | null;
}
interface Problem { id: string; state: string; attempts: number; lastError: string | null; updatedAt: string; restaurantId: string; restaurant: { name: string }; order: { code: string } }
interface Answer { flagOn: boolean; rows: Row[]; total: number; truncated: boolean; kpis: { restaurants: number; connected: number; needsAttention: number; sent24h: number }; problems: Problem[] }
const STATE: Record<string, { label: string; tone: Tone; icon: IconName }> = {
  on: { label: 'On', tone: 'success', icon: 'checkmark-circle' }, paused: { label: 'Paused', tone: 'neutral', icon: 'pause-circle' },
  test_failed: { label: 'Connection failed', tone: 'danger', icon: 'alert-circle' }, not_set_up: { label: 'Not set up', tone: 'neutral', icon: 'ellipse-outline' },
};

export default function Novaryq() {
  const { c } = useTheme();
  const router = useRouter();
  const [text, setText] = useState('');
  const [view, setView] = useState('all');
  const q = useDebounced(text).trim();
  const load = useKept(useLoad<Answer>(`/api/app/admin/system/novaryq?${new URLSearchParams({ q, view })}`, { everyMs: 30_000 }));
  const d = load.data;
  const open = (id: string, name: string) => router.push({ pathname: '/p/system/novaryq/[id]', params: { id, name } });
  return (
    <Screen title="Novaryq POS" back load={load} scroll={false}
      top={<>
        <View style={{ paddingHorizontal: space.lg }}><SearchField value={text} onChangeText={setText} placeholder="Find a restaurant" /></View>
        <Chips value={view} onChange={setView} items={[{ id: 'all', label: 'All restaurants' }, { id: 'on', label: 'On' }, { id: 'attention', label: 'Needs a look' }, { id: 'not_set_up', label: 'Not set up' }]} />
      </>}>
      <FlashList data={d?.rows ?? []} keyExtractor={(r) => r.id} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={d ? (
          <View style={{ gap: space.md, paddingBottom: space.md }}>
            <Card tone={d.flagOn ? 'success' : 'warning'}>
              <Badge text={d.flagOn ? 'Switch: on' : 'Switch: off'} tone={d.flagOn ? 'success' : 'warning'} icon={d.flagOn ? 'checkmark-circle' : 'pause-circle'} />
              <Txt>{d.flagOn ? 'Restaurants that are on send their orders to Novaryq and get kitchen steps and sold-out dishes back.' : 'Nothing is sent while the switch is off. Flavrly and Novaryq work on their own.'}</Txt>
              <Txt v="small" color="muted">The switch is in the settings of the server, not in this app.</Txt>
            </Card>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
              <StatTile label="Restaurants" value={String(d.kpis.restaurants)} icon="storefront" />
              <StatTile label="On" value={String(d.kpis.connected)} icon="link" />
              <StatTile label="Needs a look" value={String(d.kpis.needsAttention)} icon={d.kpis.needsAttention ? 'warning' : 'checkmark-circle'} tone={d.kpis.needsAttention ? 'warning' : 'success'} />
              <StatTile label="Orders sent, 24 hours" value={String(d.kpis.sent24h)} icon="paper-plane" />
            </View>
            {d.truncated && <Txt v="small" color="muted">{`The first ${d.rows.length} of ${d.total}. Search to find the others.`}</Txt>}
          </View>
        ) : null}
        ListEmptyComponent={<Empty icon="storefront-outline" title="No restaurant matches" />}
        ListFooterComponent={d ? (
          <Card style={{ marginTop: space.md }}>
            <Head>Orders that were not sent</Head>
            {d.problems.length === 0 && <Txt color="muted">None.</Txt>}
            {d.problems.map((p) => (
              <View key={p.id} style={{ gap: space.xs, paddingVertical: space.sm }}>
                <Txt v="strong" translate="no">{`${p.restaurant.name} · ${p.order.code}`}</Txt>
                <Wrap><Badge text={SYNC[p.state]?.label ?? p.state} tone={SYNC[p.state]?.tone} icon="alert-circle" /><Txt v="small" color="muted">{`${p.attempts} tries, ${dayClock(p.updatedAt)}`}</Txt></Wrap>
                {p.lastError ? <Txt v="small" translate="no">{p.lastError}</Txt> : null}
                <Button kind="outline" title="Open the restaurant" onPress={() => open(p.restaurantId, p.restaurant.name)} />
              </View>
            ))}
          </Card>
        ) : null}
        renderItem={({ item: r }) => {
          const state = STATE[r.state] ?? STATE.not_set_up!;
          const health = HEALTH[r.health];
          return (
            <Card onPress={() => open(r.id, r.name)} label={`${r.name}, ${state.label}`}>
              <Txt v="heading" translate="no">{r.name}</Txt>
              <Txt v="small" color="muted" translate="no">{[r.city, `/r/${r.slug}`, r.status !== 'ACTIVE' && r.status.toLowerCase()].filter(Boolean).join(' · ')}</Txt>
              <Wrap><Badge text={state.label} tone={state.tone} icon={state.icon} />{health && r.health !== 'not_connected' && <Badge text={health.label} tone={health.tone} icon={health.icon} />}{r.menuMaster && <Badge text="Menu comes from Novaryq" />}</Wrap>
              {r.state === 'test_failed' && r.lastError ? <Txt v="small" color="danger" translate="no">{r.lastError}</Txt> : null}
              <Txt v="small" color="muted">{`${r.branchesLinked} of ${r.branchesTotal} branches linked, ${r.itemsLinked} dishes linked`}</Txt>
              <Txt v="small" color="muted">{`${r.sent} orders sent, ${r.sent24h} in 24 hours`}</Txt>
              {r.failed + r.dead > 0 && <Txt v="small" color="danger">{`${r.failed} failed, ${r.dead} given up`}</Txt>}
              {r.lastWebhookAt && <Txt v="small" color="muted">{`Last message from Novaryq ${dayClock(r.lastWebhookAt)}`}</Txt>}
            </Card>
          );
        }} />
    </Screen>
  );
}
