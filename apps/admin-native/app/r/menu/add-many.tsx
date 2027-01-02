import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Card, Field, IconButton, Screen, Txt, useFeedback } from '@/components/ui';
import { PasteSheet, Pick, useUnsaved, VegChoice } from '@/components/menu/parts';
import { api, ApiError } from '@/lib/api';
import { saidBy, useMenu } from '@/lib/menu';
import { parsePastedItems, type PastedItem } from '@/lib/menu-paste';
import { amountOf, dishCount, typedAmount, vegDoubt } from '@/lib/menu-rules';
import { markOf } from '@/lib/menu-veg-mark';
import { space, useTheme } from '@/lib/theme';

type Line = PastedItem & { key: number };
const NEW = 'new';
const MAX = 100;
let lastKey = 0;
const blank = (n: number): Line[] => Array.from({ length: n }, () => ({ key: ++lastKey, name: '', price: '', isVeg: null, description: '' }));
const used = (r: Line) => !!(r.name.trim() || r.price || r.description.trim());

/** Type or paste many new dishes into one category and save them together. */
export default function AddMany() {
  const { c } = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ category?: string }>();
  const { ask, toast } = useFeedback();
  const { load, menu } = useMenu();
  const [chosen, setChosen] = useState<string | null>(params.category ?? null);
  const [newName, setNewName] = useState('');
  const [rows, setRows] = useState(() => blank(3));
  const [taken, setTaken] = useState<string[]>([]);
  const [pasting, setPasting] = useState(false);
  const [busy, setBusy] = useState(false);

  const categories = menu?.categories ?? [];
  const categoryId = chosen ?? categories[0]?.id ?? NEW;
  const categoryName = categoryId === NEW ? newName : categories.find((x) => x.id === categoryId)?.name;
  const mark = (r: Line) => markOf(r.isVeg, r.name, categoryName);
  const filled = rows.filter(used);
  const missing = filled.some((r) => !r.name.trim() || amountOf(r.price) === null || mark(r) === null);
  const leave = useUnsaved(filled.length > 0);
  const set = (key: number, change: Partial<Line>) => setRows((p) => p.map((r) => (r.key === key ? { ...r, ...change } : r)));

  function paste(text: string) {
    const items = parsePastedItems(text);
    const room = MAX - filled.length;
    setRows([...filled, ...items.slice(0, room).map((i) => ({ ...i, key: ++lastKey }))]);
    if (items.length > room) toast(`Only the first ${dishCount(room)} fit. Save these, then add the rest.`, 'info');
  }

  async function save() {
    const doubt = vegDoubt(filled.map((r) => ({ name: r.name, isVeg: mark(r) })));
    if (doubt && (await ask({ title: 'Are they really veg?', body: doubt, yes: 'Save as veg', no: 'Go back', danger: true })) === null) return;
    setBusy(true);
    setTaken([]);
    try {
      let target = categoryId;
      if (target === NEW) {
        // A new category is saved before its dishes, so a retry after a mistake must not make it twice.
        const same = categories.find((x) => x.name.trim().toLowerCase() === newName.trim().toLowerCase());
        target = same?.id ?? (await api<{ id: string }>('/api/admin/menu/categories', { json: { branchId: menu!.branchId, name: newName.trim() } })).id;
        setChosen(target);
        if (!same) await load.reload();
      }
      const r = await api<{ count: number }>('/api/admin/menu/items/bulk-add', {
        timeoutMs: 60_000,
        json: { branchId: menu!.branchId, categoryId: target, items: filled.map((i) => ({ name: i.name.trim(), price: Number(i.price), isVeg: mark(i), ...(i.description.trim() ? { description: i.description.trim() } : {}) })) },
      });
      toast(`Added ${dishCount(r.count)}`);
      leave(() => router.back());
    } catch (e) {
      if (e instanceof ApiError) setTaken(((e.body as { duplicates?: string[] } | null)?.duplicates ?? []).map((d) => d.toLowerCase()));
      toast(saidBy(e), 'danger');
    } finally { setBusy(false); }
  }

  return (
    <Screen title="Add many dishes" back load={load}
      footer={
        <>
          {filled.length > 0 && missing && <Txt v="small" color="muted">Every dish needs a name, a price, and veg or non-veg.</Txt>}
          <Button title={`Add ${dishCount(filled.length)}`} busy={busy} disabled={!menu?.branchId || filled.length === 0 || missing || (categoryId === NEW && !newName.trim())} onPress={() => void save()} />
        </>
      }>
      <Pick label="Category" value={categoryId} onChange={setChosen} options={[...categories.map((x) => ({ id: x.id, label: x.name, raw: true })), { id: NEW, label: '+ New category' }]} />
      {categoryId === NEW && <Field label="New category name" value={newName} maxLength={120} placeholder="For example Starters" onChangeText={setNewName} />}
      <Button kind="soft" icon="clipboard-outline" title="Paste a list" disabled={filled.length >= MAX} onPress={() => setPasting(true)} />
      {filled.length > 1 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
          <Txt v="small" color="muted">Mark every dish:</Txt>
          {([[true, 'Veg'], [false, 'Non-veg']] as const).map(([v, l]) => <Button key={l} small kind="outline" title={l} onPress={() => setRows((p) => p.map((r) => (used(r) ? { ...r, isVeg: v } : r)))} style={{ minHeight: 48 }} />)}
        </View>
      )}
      {rows.map((r, i) => {
        const dup = taken.includes(r.name.trim().toLowerCase());
        return (
          <Card key={r.key} style={dup ? { borderColor: c.danger } : undefined}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Txt v="heading" style={{ flex: 1 }}>{`Dish ${i + 1}`}</Txt>
              <IconButton icon="close" label={`Remove dish ${i + 1}`} onPress={() => setRows((p) => (p.length > 1 ? p.filter((x) => x.key !== r.key) : blank(1)))} />
            </View>
            <Field label="Name" value={r.name} maxLength={120} error={dup ? 'This name is already on your menu or repeated here.' : null} onChangeText={(name) => set(r.key, { name })} />
            <Field label="Price (₹)" value={r.price} keyboardType="decimal-pad" onChangeText={(v) => set(r.key, { price: typedAmount(v) })} />
            <VegChoice value={mark(r)} name={r.name} onChange={(isVeg) => set(r.key, { isVeg })} />
            <Field label="Description (optional)" value={r.description} maxLength={500} onChangeText={(description) => set(r.key, { description })} />
          </Card>
        );
      })}
      <Button kind="outline" icon="add" title="More rows" disabled={rows.length >= MAX} onPress={() => setRows((p) => [...p, ...blank(Math.min(3, MAX - p.length))])} />
      <PasteSheet open={pasting} onClose={() => setPasting(false)} onText={paste} hint="Copy rows from a spreadsheet or a message: name, price, veg or non-veg, description. For example: Dal Fry 180" />
    </Screen>
  );
}
