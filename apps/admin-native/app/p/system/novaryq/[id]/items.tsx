import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { ChoiceSheet, Note, Pick } from '@/components/menu/parts';
import { useSteps } from '@/components/people/parts';
import { onQuickScroll, QUICK_SPACE } from '@/components/shell';
import { at, send, SWITCH_OFF, type Overview } from '@/components/system/novaryq';
import { Badge, Button, Card, Empty, Screen, SearchField, Txt } from '@/components/ui';
import { money } from '@/lib/format';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Dish { id: string; name: string; category: string; price: number; isAvailable: boolean; linkedCode: string | null }
interface Mapping { items: Dish[]; novaryqItems: { itemCode: string; name: string }[]; suggestions: { menuItemId: string; itemCode: string }[] }

export default function NovaryqDishes() {
  const { c } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const over = useLoad<Overview>(at(id));
  const branches = over.data?.branches.filter((b) => b.location) ?? [];
  const [chosen, setChosen] = useState<string | null>(null);
  const branch = branches.find((b) => b.id === chosen) ?? branches[0];
  const load = useLoad<Mapping>(branch ? at(id, `/items?branchId=${encodeURIComponent(branch.id)}`) : null);
  const { busy, run, guard, toast } = useSteps(load.reload);
  const [text, setText] = useState('');
  const [linking, setLinking] = useState<Dish | null>(null);
  const d = load.data;
  const off = !over.data?.flagEnabled || !!busy;
  const q = text.trim().toLowerCase();
  const rows = (d?.items ?? []).filter((i) => !q || `${i.name} ${i.category} ${i.linkedCode ?? ''}`.toLowerCase().includes(q));
  const nameOf = (code: string) => d?.novaryqItems.find((n) => n.itemCode === code)?.name;
  const link = (dish: Dish, itemCode: string | null) => void run(dish.id, async () => { await send(id, '/items', 'PUT', { menuItemId: dish.id, itemCode }); toast(itemCode ? 'Linked' : 'Unlinked'); });
  const auto = () => void guard('auto', { title: `Link ${d?.suggestions.length ?? 0} dishes by their name?`, body: 'Look through the list afterwards. Each link can be changed.', yes: 'Link them' }, async () => toast(`${(await send(id, '/items/auto-match', 'POST', { branchId: branch!.id })).linked ?? 0} dishes linked`));

  if (over.data && !branch) return <Screen title="Link the dishes" back load={over}><Empty icon="link-outline" title="No branch is linked yet" body="Link a branch to its Novaryq location first." /></Screen>;
  return (
    <Screen title="Link the dishes" back load={over.data ? load : over} scroll={false}
      top={<View style={{ paddingHorizontal: space.lg }}><SearchField value={text} onChangeText={setText} placeholder="Find a dish" /></View>}>
      <FlashList data={rows} keyExtractor={(i) => i.id} extraData={busy} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={
          <View style={{ gap: space.md, paddingBottom: space.md }}>
            {over.data && !over.data.flagEnabled && <Note>{SWITCH_OFF}</Note>}
            {branches.length > 1 && <Pick label="Branch" value={branch?.id ?? null} options={branches.map((b) => ({ id: b.id, label: b.name, raw: true }))} onChange={setChosen} />}
            {d && <Txt>{`${d.items.filter((i) => !i.linkedCode).length} of ${d.items.length} dishes are not linked. An order with such a dish is not sent to the POS.`}</Txt>}
            {!!d?.suggestions.length && <Button kind="soft" icon="link" title={`Link ${d.suggestions.length} by their name`} busy={busy === 'auto'} disabled={off} onPress={auto} />}
          </View>
        }
        ListEmptyComponent={<Empty icon="restaurant-outline" title="No dish matches" />}
        renderItem={({ item: i }) => {
          const idea = d?.suggestions.find((s) => s.menuItemId === i.id)?.itemCode;
          return (
            <Card>
              <Txt v="strong" translate="no">{i.name}</Txt>
              <Txt v="small" color="muted" translate="no">{`${i.category} · ${money(i.price)}`}</Txt>
              {!i.isAvailable && <Badge text="Not available" icon="pause-circle" />}
              {i.linkedCode
                ? <><Badge text="Linked" tone="success" icon="link" /><Txt translate="no">{`${nameOf(i.linkedCode) ?? ''} (${i.linkedCode})`}</Txt>{!nameOf(i.linkedCode) && <Txt v="small" color="warning">This one is not in the Novaryq menu any more.</Txt>}</>
                : <Badge text="Not linked" tone="warning" icon="warning" />}
              {!i.linkedCode && idea && <Button kind="soft" icon="link" title={`Link to ${nameOf(idea) ?? idea}`} busy={busy === i.id} disabled={off} onPress={() => link(i, idea)} />}
              <Button kind="outline" title={i.linkedCode ? 'Change the link' : 'Choose the Novaryq dish'} disabled={off} onPress={() => setLinking(i)} />
            </Card>
          );
        }} />
      <ChoiceSheet open={!!linking} title={linking?.name ?? ''} value={linking?.linkedCode ?? ''} onClose={() => setLinking(null)}
        options={[{ id: '', label: 'Not linked' }, ...(d?.novaryqItems ?? []).map((n) => ({ id: n.itemCode, label: `${n.name} (${n.itemCode})`, raw: true }))]}
        onChange={(v) => { const dish = linking; setLinking(null); if (dish && v !== (dish.linkedCode ?? '')) link(dish, v || null); }} />
    </Screen>
  );
}
