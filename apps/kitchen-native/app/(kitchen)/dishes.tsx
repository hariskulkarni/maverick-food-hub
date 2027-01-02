import { useState } from 'react';
import { View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Badge, Button, Chips, Empty, Screen, SearchField, Txt, useFeedback } from '@/components/ui';
import { api, saidBy } from '@/lib/api';
import { useSession } from '@/lib/session';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Dish { id: string; name: string; category: string; branchId: string; branch: string; isAvailable: boolean }
type Row = Dish | string;

export default function Dishes() {
  const { c } = useTheme();
  const { toast } = useFeedback();
  const { me } = useSession();
  const load = useLoad<{ items: Dish[] }>('/api/app/kitchen/dishes', { everyMs: 60_000 });
  const [text, setText] = useState('');
  const [only, setOnly] = useState<'all' | 'out'>('all');
  const [busy, setBusy] = useState<string[]>([]);
  const many = (me?.restaurants.flatMap((r) => r.branches).length ?? 0) > 1;

  async function change(d: Dish, isAvailable: boolean) {
    if (busy.includes(d.id)) return;
    setBusy((b) => [...b, d.id]);
    try {
      const r = await api<{ isAvailable: boolean }>(`/api/kitchen/menu/${d.id}`, { method: 'PATCH', json: { isAvailable } });
      load.mutate((all) => ({ items: all.items.map((i) => (i.id === d.id ? { ...i, isAvailable: r.isAvailable } : i)) }));
      toast(r.isAvailable ? `${d.name} is back on sale` : `${d.name} is marked sold out`);
    } catch (e) { toast(`${d.name}: ${saidBy(e)}`, 'danger'); void load.reload(); } finally { setBusy((b) => b.filter((id) => id !== d.id)); }
  }

  const items = load.data?.items ?? [];
  const out = items.filter((d) => !d.isAvailable).length;
  const words = text.trim().toLowerCase();
  const shown = items.filter((d) => (only === 'all' || !d.isAvailable) && d.name.toLowerCase().includes(words));
  const rows: Row[] = [];
  let group = '';
  for (const d of shown) {
    const g = many ? `${d.branch}: ${d.category}` : d.category;
    if (g !== group) rows.push((group = g));
    rows.push(d);
  }
  return (
    <Screen title="Dishes" sub="Customers cannot order a sold-out dish." load={load} scroll={false}
      top={<>
        <View style={{ paddingHorizontal: space.lg }}><SearchField value={text} onChangeText={setText} placeholder="Find a dish" /></View>
        <Chips value={only} onChange={setOnly} items={[{ id: 'all', label: 'All dishes', count: items.length }, { id: 'out', label: 'Sold out', count: out }]} />
      </>}>
      <FlashList
        data={rows} extraData={busy} keyExtractor={(r, n) => (typeof r === 'string' ? `${r}${n}` : r.id)} getItemType={(r) => (typeof r === 'string' ? 'group' : 'dish')}
        refreshing={load.refreshing} onRefresh={() => void load.refresh()} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xxl }}
        ListEmptyComponent={<Empty icon="restaurant-outline" title={only === 'out' && !words ? 'Nothing is sold out' : 'No dishes found'} />}
        renderItem={({ item: d }) => typeof d === 'string' ? <Txt v="strong" color="muted" translate="no" accessibilityRole="header" style={{ paddingTop: space.lg, paddingBottom: space.xs }}>{d}</Txt> : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: c.border }}>
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 170, gap: 2 }}>
              <Txt v="heading" translate="no" color={d.isAvailable ? 'text' : 'muted'} style={d.isAvailable ? undefined : { textDecorationLine: 'line-through' }}>{d.name}</Txt>
              {d.isAvailable ? <Badge text="On sale" tone="success" icon="checkmark" /> : <Badge text="Sold out" tone="danger" icon="close" />}
            </View>
            <Button kind={d.isAvailable ? 'outline' : 'success'} title={d.isAvailable ? 'Mark sold out' : 'Back on sale'} label={d.isAvailable ? `Mark ${d.name} sold out` : `Put ${d.name} back on sale`} busy={busy.includes(d.id)} onPress={() => void change(d, !d.isAvailable)} style={{ minWidth: 150 }} />
          </View>
        )}
      />
    </Screen>
  );
}
