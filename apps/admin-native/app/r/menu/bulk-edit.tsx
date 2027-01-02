import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Card, Empty, Field, Screen, Txt, useFeedback } from '@/components/ui';
import { Note, Pick, Segments, useUnsaved } from '@/components/menu/parts';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { getPicked, saidBy, setPicked, useMenu } from '@/lib/menu';
import { dishCount, priceChange, pricePreview, typedAmount, typedWhole, vegDoubt, type PriceMode } from '@/lib/menu-rules';
import { space, useTheme } from '@/lib/theme';

const KEEP = 'keep';

/** Change the same things on every selected dish. What stays on "No change" is not touched. */
export default function BulkEdit() {
  const { c } = useTheme();
  const router = useRouter();
  const { category } = useLocalSearchParams<{ category?: string }>();
  const { ask, toast } = useFeedback();
  const { load, menu } = useMenu();
  const [ids] = useState(() => new Set(category ? [] : getPicked()));
  const [categoryId, setCategoryId] = useState(KEEP);
  const [veg, setVeg] = useState(KEEP);
  const [sale, setSale] = useState(KEEP);
  const [spicy, setSpicy] = useState(KEEP);
  const [prep, setPrep] = useState('');
  const [mode, setMode] = useState<PriceMode>('keep');
  const [amount, setAmount] = useState('');
  const [round, setRound] = useState<0 | 1 | 5 | 10>(0);
  const [limit, setLimit] = useState(30);
  const [busy, setBusy] = useState(false);

  const dishes = menu?.dishes.filter((d) => (category ? d.categoryId === category : ids.has(d.id))) ?? [];
  const price = priceChange(mode, amount, round);
  const lines = price ? pricePreview(dishes, price) : [];
  const below = lines.some((l) => l.to < 0);
  const sized = mode === 'set' ? dishes.filter((d) => d.variants.length > 0).length : 0;
  const badPrep = prep !== '' && !(Number(prep) >= 1 && Number(prep) <= 180);
  const patch = {
    ...(categoryId !== KEEP ? { categoryId } : {}),
    ...(veg !== KEEP ? { isVeg: veg === 'veg' } : {}),
    ...(sale !== KEEP ? { isAvailable: sale === 'on' } : {}),
    ...(spicy !== KEEP ? { spicyLevel: Number(spicy) } : {}),
    ...(prep !== '' ? { prepTimeMin: Number(prep) } : {}),
    ...(price ? { price } : {}),
  };
  const dirty = Object.keys(patch).length > 0 || mode !== 'keep';
  const ready = Object.keys(patch).length > 0 && !below && !badPrep && (mode === 'keep' || !!price) && dishes.length > 0;
  const leave = useUnsaved(dirty);

  async function save() {
    const doubt = vegDoubt(dishes.map((d) => ({ name: d.name, isVeg: patch.isVeg })));
    if (doubt && (await ask({ title: 'Are they really veg?', body: doubt, yes: 'Save as veg', no: 'Go back', danger: true })) === null) return;
    setBusy(true);
    try {
      const r = await api<{ count: number }>('/api/admin/menu/items/bulk', { json: { ids: dishes.map((d) => d.id), patch }, timeoutMs: 60_000 });
      toast(`Changed ${dishCount(r.count)}`);
      setPicked(null);
      leave(() => router.back());
    } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(false); }
  }

  return (
    <Screen title={menu ? `Edit ${dishCount(dishes.length)}` : 'Edit dishes'} back load={load}
      footer={<Button title={`Change ${dishCount(dishes.length)}`} busy={busy} disabled={!ready} onPress={() => void save()} />}>
      {dishes.length === 0 ? <Empty icon="checkbox-outline" title="No dish selected" body="Go back to the menu and select the dishes to change." /> : (
        <>
          <Txt color="muted">Only what you set here changes. Everything else stays as it is.</Txt>
          <Pick label="Price" value={mode} onChange={setMode} options={[
            { id: 'keep', label: 'No change' }, { id: 'more', label: 'Increase by ₹' }, { id: 'less', label: 'Decrease by ₹' },
            { id: 'percentMore', label: 'Increase by %' }, { id: 'percentLess', label: 'Decrease by %' }, { id: 'set', label: 'Set to ₹' },
          ]} />
          {mode !== 'keep' && (
            <Card>
              <Field label={mode.startsWith('percent') ? 'Percent' : 'Amount (₹)'} value={amount} keyboardType="decimal-pad" onChangeText={(v) => setAmount(typedAmount(v))}
                error={amount && !price ? (mode === 'percentLess' ? 'Enter 0 to 100.' : mode === 'percentMore' ? 'Enter 0 to 1000.' : 'Enter an amount, for example 10 or 7.50.') : null} />
              {mode !== 'set' && <Segments label="Round new prices" value={round} onChange={setRound} options={[{ id: 0, label: 'Do not round' }, { id: 1, label: 'To ₹1' }, { id: 5, label: 'To ₹5' }, { id: 10, label: 'To ₹10' }]} />}
              {lines.length > 0 && <Txt v="heading">New prices</Txt>}
              {below && <Note tone="danger">A price cannot go below ₹0. Use a smaller amount.</Note>}
              {lines.slice(0, limit).map((l) => (
                <View key={l.key} accessible accessibilityLabel={`${l.name}: ${money(l.from)} becomes ${money(l.to)}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: c.border }}>
                  <Txt translate="no" style={{ flex: 1 }}>{l.name}</Txt>
                  <Txt num color="muted" style={{ textDecorationLine: 'line-through' }}>{money(l.from)}</Txt>
                  <Txt v="strong" num color={l.to < 0 ? 'danger' : 'text'}>{money(l.to)}</Txt>
                </View>
              ))}
              {lines.length > limit && <Button kind="outline" title={`Show more (${lines.length - limit} left)`} onPress={() => setLimit(limit + 100)} />}
              {lines.length > 0 && mode !== 'set' && <Txt v="small" color="muted">Sizes change too. Add-on prices stay the same.</Txt>}
              {lines.length > 0 && sized > 0 && <Txt v="small" color="muted">{`${dishCount(sized)} here ${sized === 1 ? 'has' : 'have'} sizes. Customers pay the size price, which does not change. Edit those sizes one by one.`}</Txt>}
            </Card>
          )}
          <Segments label="Availability" value={sale} onChange={setSale} options={[{ id: KEEP, label: 'No change' }, { id: 'on', label: 'Available' }, { id: 'off', label: 'Sold out' }]} />
          <Pick label="Move to category" value={categoryId} onChange={setCategoryId} options={[{ id: KEEP, label: 'No change' }, ...(menu?.categories ?? []).map((x) => ({ id: x.id, label: x.name, raw: true }))]} />
          <Segments label="Veg or non-veg" value={veg} onChange={setVeg} options={[{ id: KEEP, label: 'No change' }, { id: 'veg', label: 'Veg' }, { id: 'nonveg', label: 'Non-veg' }]} />
          <Segments label="Spicy level" value={spicy} onChange={setSpicy} options={[{ id: KEEP, label: 'No change' }, { id: '0', label: 'Mild' }, { id: '1', label: 'Spicy' }, { id: '2', label: 'Hot' }, { id: '3', label: 'Very hot' }]} />
          <Field label="Prep time (minutes)" value={prep} keyboardType="number-pad" maxLength={3} placeholder="No change" error={badPrep ? 'Enter 1 to 180 minutes.' : null} onChangeText={(v) => setPrep(typedWhole(v))} />
        </>
      )}
    </Screen>
  );
}
