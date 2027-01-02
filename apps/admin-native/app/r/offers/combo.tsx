import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Note } from '@/components/menu/parts';
import { DishPicker } from '@/components/offers/dish-picker';
import { NumberField, Stepper, WidePhoto } from '@/components/offers/parts';
import { useDraft } from '@/components/offers/use-draft';
import { useChoices, usePromotions } from '@/components/offers/use-promotions';
import { Button, Card, Empty, Field, Row, Screen, Toggle, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { saidBy } from '@/lib/menu';
import { changes, comboBody, comboDraft, comboWrong, type Combo, type Promotions } from '@/lib/offers';
import { space } from '@/lib/theme';

export default function ComboScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const load = usePromotions();
  const p = load.data;
  const combo = p?.combos.find((x) => x.id === id);
  if (p?.comboBranchId && (combo || !id)) return <ComboForm key={id ?? 'new'} p={p} combo={combo} branchId={p.comboBranchId} reload={load.reload} />;
  return <Screen back title="Combo" load={load}>{p && <Empty icon="layers-outline" title={p.comboBranchId ? 'This combo is not here any more' : 'No branch yet'} body={p.comboBranchId ? 'Someone may have deleted it, or you changed the restaurant.' : 'Add a branch first. Combos belong to a branch.'} />}</Screen>;
}

function ComboForm({ p, combo, branchId, reload }: { p: Promotions; combo?: Combo; branchId: string; reload: () => Promise<void> }) {
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const start = comboDraft(combo);
  const f = useDraft(start, comboWrong);
  const { data: d, set, errors } = f;
  const { dishes, categories } = useChoices(p, branchId);
  const dish = (id: string) => p.dishes.find((x) => x.id === id);
  const apart = d.items.reduce((n, i) => n + (dish(i.menuItemId)?.price ?? 0) * i.quantity, 0);
  const price = Number(d.price) || 0;
  const missing = d.items.flatMap((i) => (dish(i.menuItemId)?.isAvailable === false ? [dish(i.menuItemId)!.name] : []));
  const save = () => f.save(combo ? `/api/admin/combos/${combo.id}` : '/api/admin/combos', combo ? 'PATCH' : 'POST', combo ? changes(comboBody(d), comboBody(start)) : { ...comboBody(d), branchId }, async () => { await reload(); f.leave(() => router.back()); });

  async function remove() {
    if ((await ask({ title: `Delete the combo ${combo!.name}?`, body: 'Customers can no longer order it. A combo of past orders stays in your list, switched off.', yes: 'Delete the combo', no: 'Keep it', danger: true })) === null) return;
    f.setBusy(true);
    try {
      const r = await api<{ mode: 'hard' | 'soft' }>(`/api/admin/combos/${combo!.id}`, { method: 'DELETE' });
      toast(r.mode === 'soft' ? 'Switched off. It is part of past orders, so it stays in your list.' : 'Deleted');
      await reload();
      f.leave(() => router.back());
    } catch (e) { toast(saidBy(e), 'danger'); } finally { f.setBusy(false); }
  }

  return (
    <Screen back title={combo ? 'Edit combo' : 'New combo'} footer={<Button title={combo ? 'Save changes' : 'Create the combo'} busy={f.busy} disabled={f.sending || (!!combo && !f.dirty)} onPress={() => void save()} />}>
      <WidePhoto value={d.imageUrl} folder="combos" onChange={(imageUrl) => set({ imageUrl })} onBusy={f.setSending} />
      <Field label="Name" value={d.name} maxLength={120} error={errors.name} onChangeText={(name) => set({ name })} />
      <Field label="Description" value={d.description} maxLength={1000} multiline error={errors.description} onChangeText={(description) => set({ description })} />
      <DishPicker label="Dishes" dishes={dishes} categories={categories} value={d.items.map((i) => i.menuItemId)} error={errors.items} hint="At least two different dishes"
        onChange={(v) => set({ items: v.map((id) => d.items.find((i) => i.menuItemId === id) ?? { menuItemId: id, quantity: 1 }) })} />
      {d.items.length > 0 && (
        <Card>
          {d.items.map((i) => (
            <View key={i.menuItemId} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <View style={{ flex: 1 }}><Txt translate="no">{dish(i.menuItemId)?.name ?? ''}</Txt><Txt v="small" color="muted" num>{money(dish(i.menuItemId)?.price)}</Txt></View>
              <Stepper label={`How many: ${dish(i.menuItemId)?.name ?? ''}`} value={i.quantity} onChange={(quantity) => set({ items: d.items.map((x) => (x.menuItemId === i.menuItemId ? { ...x, quantity } : x)) })} />
            </View>
          ))}
        </Card>
      )}
      {missing.length > 0 && <><Note>Customers cannot order this combo while one of its dishes is sold out:</Note><Txt v="small" translate="no">{missing.join(', ')}</Txt></>}
      <NumberField label="Price of the combo (₹)" value={d.price} onChange={(v) => set({ price: v })} error={errors.price} />
      {apart > 0 && price > 0 && (
        <Card style={{ gap: space.sm }}>
          <Txt v="strong">What the customer gets</Txt>
          <Txt num>{`One by one: ${money(apart)}`}</Txt>
          <Txt num>{`As a combo: ${money(price)}`}</Txt>
          {apart > price ? <Txt v="strong" color="success">{`Customer saves ${money(apart - price)}`}</Txt> : <Txt color="warning">The combo is not cheaper than its dishes one by one.</Txt>}
        </Card>
      )}
      <Card><Toggle title="On sale" sub={d.isAvailable ? 'Customers can order it' : 'Customers do not see it'} value={d.isAvailable} onChange={(isAvailable) => set({ isAvailable })} /></Card>
      <NumberField whole label="Place in the list" value={d.sortOrder} onChange={(sortOrder) => set({ sortOrder })} hint="Lower numbers come first." />
      <Field label="Name in the web address" value={d.slug} autoCapitalize="none" autoCorrect={false} maxLength={120} error={errors.slug} onChangeText={(v) => set({ slug: v.toLowerCase().replace(/[^a-z0-9-]+/g, '-') })} hint="Leave it empty and it is made from the name." />
      {combo && <Card><Row icon="trash-outline" tone="danger" title="Delete" sub="Asks first" onPress={() => { if (!f.busy) void remove(); }} /></Card>}
    </Screen>
  );
}
