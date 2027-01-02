import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { FormSheet, Note, Pick, Segments, TimeField } from '@/components/menu/parts';
import { DishPicker } from '@/components/offers/dish-picker';
import { DayPicker, HoursText, NumberField, PriorityField } from '@/components/offers/parts';
import { PricePreview } from '@/components/offers/preview';
import { useDraft } from '@/components/offers/use-draft';
import { useChoices, usePromotions } from '@/components/offers/use-promotions';
import { WhenField } from '@/components/offers/when-field';
import { Button, Card, Chips, Empty, Field, IconButton, Screen, Toggle, Txt } from '@/components/ui';
import { HAPPY_PRESETS, happyBody, happyChanges, happyDraft, happyExample, happyPreview, happyWrong, type HappyDiscount, type HappyHour, type HappyScope, type Promotions } from '@/lib/offers';
import { byHours, windowProblem, windowRows, type Hours } from '@/lib/offers-when';
import { space } from '@/lib/theme';

export default function HappyHourScreen() {
  const { id, preset } = useLocalSearchParams<{ id?: string; preset?: string }>();
  const load = usePromotions();
  const p = load.data;
  const rule = p?.happyHours.find((r) => r.id === id);
  if (p && (rule || !id)) return <HappyForm key={id ?? 'new'} p={p} rule={rule} preset={HAPPY_PRESETS[Number(preset ?? NaN)]} reload={load.reload} />;
  return <Screen back title="Happy hour" load={load}>{p && <Empty icon="time-outline" title="This happy hour is not here any more" body="You may have changed the restaurant." />}</Screen>;
}

const SCOPES: { id: HappyScope; label: string }[] = [{ id: 'RESTAURANT', label: 'Whole menu' }, { id: 'CATEGORY', label: 'One category' }, { id: 'MENU_ITEM', label: 'One dish' }, { id: 'COMBO', label: 'One combo' }];
const same = (a: Hours) => (b: Hours) => a.dayOfWeek === b.dayOfWeek && a.startMin === b.startMin && a.endMin === b.endMin;

function HappyForm({ p, rule, preset, reload }: { p: Promotions; rule?: HappyHour; preset?: (typeof HAPPY_PRESETS)[number]; reload: () => Promise<void> }) {
  const router = useRouter();
  const start = happyDraft(rule ?? { name: preset?.name, schedules: preset?.hours });
  const f = useDraft(start, happyWrong);
  const { data: d, set, errors } = f;
  const choices = useChoices(p);
  const [adding, setAdding] = useState(false);
  const example = happyExample(d, p);
  const save = () => {
    // The server needs a start; an empty one means now.
    const json = rule ? happyChanges(d, start) : { ...happyBody(d), validFrom: d.validFrom ?? new Date().toISOString() };
    return f.save(rule ? `/api/admin/happy-hours/${rule.id}` : '/api/admin/happy-hours', rule ? 'PATCH' : 'POST', json, async () => { await reload(); f.leave(() => router.back()); });
  };
  const discount = d.discountType === 'PERCENTAGE'
    ? <NumberField whole label="Percent off" value={d.percentOff} onChange={(percentOff) => set({ percentOff })} error={errors.discount} />
    : d.discountType === 'FIXED_PRICE' ? <NumberField label="New price (₹)" value={d.fixedPrice} onChange={(fixedPrice) => set({ fixedPrice })} error={errors.discount} />
      : <NumberField label="Amount off (₹)" value={d.amountOff} onChange={(amountOff) => set({ amountOff })} error={errors.discount} />;

  return (
    <Screen back title={rule ? 'Edit happy hour' : 'New happy hour'} footer={<Button title={rule ? 'Save changes' : 'Create the happy hour'} busy={f.busy} disabled={!!rule && !f.dirty} onPress={() => void save()} />}>
      <Field label="Name" value={d.name} maxLength={200} error={errors.name} onChangeText={(name) => set({ name })} />
      <Field label="Description" value={d.description} maxLength={1000} multiline error={errors.description} onChangeText={(description) => set({ description })} />

      <Txt v="heading" accessibilityRole="header">What gets cheaper</Txt>
      <Pick<HappyScope> label="Applies to" value={d.scope} options={SCOPES} onChange={(scope) => set({ scope })} />
      {d.scope === 'CATEGORY' && <Pick label="Category" value={d.categoryId} error={errors.target} options={choices.categories.map((x) => ({ id: x.id, label: x.name, raw: true }))} onChange={(categoryId) => set({ categoryId })} />}
      {d.scope === 'MENU_ITEM' && <DishPicker single label="Dish" dishes={choices.dishes} categories={choices.categories} value={d.menuItemId ? [d.menuItemId] : []} error={errors.target} empty="Choose a dish" onChange={(v) => set({ menuItemId: v[0] ?? null })} />}
      {d.scope === 'COMBO' && (p.comboNames.length ? <Pick label="Combo" value={d.comboId} error={errors.target} options={p.comboNames.map((x) => ({ id: x.id, label: x.name, raw: true }))} onChange={(comboId) => set({ comboId })} /> : <Note>There is no combo yet. Make one first.</Note>)}
      <Segments<HappyDiscount> label="Discount" value={d.discountType} options={[{ id: 'PERCENTAGE', label: 'Percent off' }, { id: 'FIXED_AMOUNT_OFF', label: 'Amount off' }, { id: 'FIXED_PRICE', label: 'New price' }]} onChange={(discountType) => set({ discountType })} />
      {discount}
      <NumberField label="Never below (₹)" value={d.minPrice} onChange={(minPrice) => set({ minPrice })} hint="The lowest price a dish may reach. Empty: no limit" error={errors.minPrice} />
      {example && !f.wrong.discount ? <PricePreview name={example.name} price={example.price} body={happyPreview(d, example.price)} /> : null}

      <Txt v="heading" accessibilityRole="header">Hours</Txt>
      <View style={{ marginHorizontal: -space.lg }}>
        <Chips value="" onChange={(i) => set({ schedules: HAPPY_PRESETS[Number(i)]!.hours })} items={HAPPY_PRESETS.map((x, i) => ({ id: String(i), label: x.name }))} />
      </View>
      {d.schedules.length === 0 ? <Note>No hours are set, so the lower prices count all day, every day.</Note> : (
        <Card>
          {byHours(d.schedules).map((w) => {
            const rows = d.schedules.filter((s) => s.startMin === w.startMin && s.endMin === w.endMin);
            return (
              <View key={`${w.startMin}-${w.endMin}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <View style={{ flex: 1 }}><HoursText rows={rows} /></View>
                <IconButton icon="trash-outline" label="Remove these hours" onPress={() => set({ schedules: d.schedules.filter((s) => !rows.includes(s)) })} />
              </View>
            );
          })}
        </Card>
      )}
      {errors.hours ? <Txt v="small" color="danger">{errors.hours}</Txt> : null}
      <Button kind="soft" icon="add" title="Add hours" onPress={() => setAdding(true)} />
      {adding && <AddHours onClose={() => setAdding(false)} onAdd={(rows) => { set({ schedules: [...d.schedules, ...rows.filter((r) => !d.schedules.some(same(r)))] }); setAdding(false); }} />}

      <Txt v="heading" accessibilityRole="header">Dates</Txt>
      <WhenField label="Starts" value={d.validFrom} onChange={(validFrom) => set({ validFrom: validFrom ?? (rule ? new Date().toISOString() : null) })} empty="Right away" error={errors.validFrom} />
      <WhenField label="Ends" value={d.validTo} onChange={(validTo) => set({ validTo })} empty="No end" atEnd error={errors.validTo} />
      <PriorityField value={d.priority} onChange={(priority) => set({ priority })} />
      <Card><Toggle title="Happy hour is on" sub={d.isActive ? 'It runs at the hours you chose' : 'Prices stay as they are'} value={d.isActive} onChange={(isActive) => set({ isActive })} /></Card>
      {rule && <Txt v="small" color="muted">A happy hour cannot be deleted. Switch it off to stop it.</Txt>}
    </Screen>
  );
}

function AddHours({ onAdd, onClose }: { onAdd: (rows: Hours[]) => void; onClose: () => void }) {
  const [w, setW] = useState({ days: [] as number[], start: 1020, end: 1200 });
  const problem = windowProblem(w);
  return (
    <FormSheet open title="Add hours" dirty={false} save="Add" canSave={!problem} error={problem} onClose={onClose} onSave={() => onAdd(windowRows(w))}>
      <DayPicker value={w.days} onChange={(days) => setW({ ...w, days })} />
      <Txt v="small" color="muted">None chosen: every day.</Txt>
      <View style={{ flexDirection: 'row', gap: space.md }}>
        <TimeField label="From" value={w.start} onChange={(s) => setW({ ...w, start: s })} />
        <TimeField label="To" end value={w.end} onChange={(end) => setW({ ...w, end })} />
      </View>
      {w.end < w.start ? <Txt v="small" color="muted">It runs into the next morning.</Txt> : null}
    </FormSheet>
  );
}
