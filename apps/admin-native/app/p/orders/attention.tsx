import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { AlertCard, SosCard, useLiveOps } from '@/components/platform/alerts';
import { SEVERITY, type Severity } from '@/components/platform/rules';
import { onQuickScroll, QUICK_SPACE } from '@/components/shell';
import { Button, Chips, Empty, Screen, Txt } from '@/components/ui';
import { space, useTheme } from '@/lib/theme';

export default function Attention() {
  const { c } = useTheme();
  const { load, alerts, busy, act, scan, scanning, canAct } = useLiveOps();
  const [only, setOnly] = useState<Severity | 'ALL'>('ALL');
  const shown = only === 'ALL' ? alerts : alerts.filter((a) => a.severity === only);
  return (
    <Screen title="Needs attention" sub={load.data && `${load.data.counts.resolvedToday} resolved today`} back load={load} scroll={false}
      top={<Chips value={only} onChange={setOnly} items={[{ id: 'ALL', label: 'All', count: alerts.length }, ...(Object.keys(SEVERITY) as Severity[]).map((id) => ({ id, label: SEVERITY[id].label, count: alerts.filter((a) => a.severity === id).length }))]} />}
      footer={canAct && <Button kind="soft" icon="scan" title="Check all orders now" busy={scanning} onPress={scan} />}>
      <FlashList data={shown} keyExtractor={(a) => a.id} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={load.data?.sos.length ? <View style={{ gap: space.md, paddingBottom: space.md }}><Txt v="heading" color="danger">Riders asking for help</Txt>{load.data.sos.map((s) => <SosCard key={s.id} sos={s} />)}</View> : null}
        ListEmptyComponent={<Empty title="All clear" body="No order is stuck. The list checks itself every 30 seconds." />}
        renderItem={({ item }) => <AlertCard alert={item} busy={busy === item.id} canAct={canAct} act={act} />} />
    </Screen>
  );
}
