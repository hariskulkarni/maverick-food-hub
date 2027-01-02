import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, Field, IconButton, Screen, Tap, Toggle, Txt, useFeedback } from '@/components/ui';
import { ChangeList, type Entry } from '@/components/menu/change-list';
import { PasteSheet, Pick, Segments, Tick, useUnsaved } from '@/components/menu/parts';
import { api } from '@/lib/api';
import { getPicked, saidBy, setPicked, useMenu } from '@/lib/menu';
import { parsePastedItems } from '@/lib/menu-paste';
import { addonProblem, dishCount, filledAddons, typedAmount, typedWhole, type AddonRow } from '@/lib/menu-rules';
import { useLoad } from '@/lib/use-load';
import { space, TOUCH, useTheme } from '@/lib/theme';

interface Known { name: string; required: boolean; minSelect: number; maxSelect: number; options: { name: string; priceDelta: number; isDefault: boolean }[]; itemIds: string[] }
const NEW = 'new';
const MAX = 50;
let lastKey = 0;
const blank = (n: number): AddonRow[] => Array.from({ length: n }, () => ({ key: ++lastKey, name: '', price: '', isDefault: false }));
const keyOf = (name: string) => name.trim().toLowerCase();

/** One add-on group for many dishes: whole categories, or dishes picked one by one. */
export default function Addons() {
  const { c } = useTheme();
  const router = useRouter();
  const { toast } = useFeedback();
  const { load, menu } = useMenu();
  const groups = useLoad<{ groups: Known[] }>(menu?.branchId ? `/api/admin/menu/addons?branchId=${menu.branchId}` : null);
  const known = groups.data?.groups ?? [];
  const [action, setAction] = useState<'save' | 'remove'>('save');
  const [from, setFrom] = useState(NEW);
  const [name, setName] = useState('');
  const [required, setRequired] = useState(false);
  const [least, setLeast] = useState('0');
  const [most, setMost] = useState('1');
  const [rows, setRows] = useState(() => blank(2));
  const [chosen, setChosen] = useState(() => new Set(getPicked()));
  const [food, setFood] = useState<'all' | 'veg' | 'nonveg'>('all');
  const [same, setSame] = useState<'update' | 'replace' | 'skip'>('update');
  const [open, setOpen] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  const [preview, setPreview] = useState<Entry[] | null>(null);
  const [busy, setBusy] = useState(false);

  const removing = action === 'remove';
  const has = new Set(known.filter((g) => keyOf(g.name) === (removing ? from : keyOf(name))).flatMap((g) => g.itemIds));
  const offered = (menu?.dishes ?? []).filter((d) => (food === 'all' || d.isVeg === (food === 'veg')) && (!removing || has.has(d.id)));
  const picked = offered.filter((d) => chosen.has(d.id));
  const already = picked.filter((d) => has.has(d.id)).length;
  const filled = filledAddons(rows);
  const stop = (removing ? (from === NEW ? 'Choose the add-on group to remove.' : null) : addonProblem({ name, required, least, most, rows })) ?? (picked.length === 0 ? 'Choose at least one dish.' : null);
  const leave = useUnsaved(!removing && filled.length > 0, preview && !busy ? () => setPreview(null) : null);

  function start(v: string) {
    setFrom(v);
    const g = known[Number(v)];
    if (v === NEW || !g) return;
    setName(g.name);
    setRequired(g.required);
    setLeast(String(g.minSelect));
    setMost(String(Math.max(1, g.maxSelect)));
    setRows(g.options.map((o) => ({ key: ++lastKey, name: o.name, price: String(o.priceDelta), isDefault: o.isDefault })));
  }
  const set = (key: number, change: Partial<AddonRow>) => setRows((p) => p.map((r) => (r.key === key ? { ...r, ...change } : r)));
  function paste(text: string) {
    const all = [...filled, ...parsePastedItems(text).map((i): AddonRow => ({ key: ++lastKey, name: i.name, price: i.price, isDefault: false }))];
    if (all.length > MAX) toast(`A group holds at most ${MAX} add-ons. The rest was left out.`, 'info');
    setRows(all.slice(0, MAX));
  }
  const toggle = (ids: string[], on: boolean) => setChosen((p) => {
    const n = new Set(p);
    for (const i of ids) if (on) n.add(i); else n.delete(i);
    return n;
  });

  async function run(look: boolean) {
    setBusy(true);
    try {
      const target = { branchId: menu!.branchId, itemIds: picked.map((d) => d.id), preview: look };
      const r = await api<{ entries: Entry[]; count: number }>('/api/admin/menu/addons', {
        timeoutMs: 60_000,
        json: removing ? { action, name: from, ...target } : {
          action, same, ...target,
          group: { name: name.trim(), required, minSelect: Number(least), maxSelect: Number(most), options: filled.map((o) => ({ name: o.name.trim(), priceDelta: Number(o.price || 0), isDefault: o.isDefault })) },
        },
      });
      if (look) { setPreview(r.entries); return; }
      toast(`Changed ${dishCount(r.count)}. You can undo it in History.`);
      setPicked(null);
      leave(() => router.back());
    } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(false); }
  }

  if (preview) {
    return (
      <Screen key="preview" title="What changes" back footer={<Button busy={busy} disabled={preview.length === 0} onPress={() => void run(false)}
        title={preview.length === 0 ? 'Nothing to change' : removing ? `Remove from ${dishCount(preview.length)}` : `Save on ${dishCount(preview.length)}`} />}>
        <ChangeList entries={preview} />
      </Screen>
    );
  }
  const names = [...new Map(known.map((g) => [keyOf(g.name), g.name])).entries()];
  return (
    <Screen key="form" title="Add-ons for many dishes" back load={load.data ? groups : load}
      footer={<>{stop && <Txt v="small" color="muted">{stop}</Txt>}<Button title={`See what will change on ${dishCount(picked.length)}`} busy={busy} disabled={!!stop} onPress={() => void run(true)} /></>}>
      <Segments label="What to do" value={action} options={[{ id: 'save', label: 'Add or change' }, { id: 'remove', label: 'Remove' }]} onChange={(v) => { setAction(v); setFrom(NEW); }} />
      {removing ? (names.length === 0 ? <Txt color="muted">No dish on this menu has add-ons yet.</Txt>
        : <Pick label="Add-on group to remove" value={from === NEW ? null : from} onChange={setFrom} options={names.map(([id, label]) => ({ id, label, raw: true }))} />
      ) : (
        <>
          {known.length > 0 && <Pick label="Start from" value={from} onChange={start} options={[{ id: NEW, label: 'A new group' }, ...known.map((g, i) => ({ id: String(i), label: g.name, raw: true, sub: `${g.options.map((o) => o.name).join(', ').slice(0, 60) || 'empty'} (${dishCount(g.itemIds.length)})` }))]} />}
          <Field label="Group name" value={name} maxLength={120} placeholder="For example Extra toppings" onChangeText={setName} />
          <Card>
            <Toggle title="Must choose" sub="The customer cannot skip this group" value={required} onChange={setRequired} />
            <View style={{ flexDirection: 'row', gap: space.md }}>
              <View style={{ flex: 1 }}><Field label="Choose at least" value={least} keyboardType="number-pad" maxLength={2} onChangeText={(v) => setLeast(typedWhole(v))} /></View>
              <View style={{ flex: 1 }}><Field label="Choose at most" value={most} keyboardType="number-pad" maxLength={2} onChangeText={(v) => setMost(typedWhole(v))} /></View>
            </View>
          </Card>
          <Card>
            <Txt v="heading">Add-ons</Txt>
            <Txt v="small" color="muted">Leave the price empty if it is free.</Txt>
            {rows.map((r, i) => (
              <View key={r.key} style={{ borderTopWidth: 1, borderTopColor: c.border, paddingTop: space.sm, gap: space.xs }}>
                <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' }}>
                  <View style={{ flex: 1 }}><Field label={`Add-on ${i + 1}`} value={r.name} maxLength={120} placeholder="For example Extra cheese" onChangeText={(v) => set(r.key, { name: v })} /></View>
                  <View style={{ width: 92 }}><Field label="+ ₹" accessibilityLabel={`Extra price of add-on ${i + 1}`} value={r.price} placeholder="0" keyboardType="decimal-pad" onChangeText={(v) => set(r.key, { price: typedAmount(v) })} /></View>
                  <IconButton icon="close" label={`Remove add-on ${i + 1}`} onPress={() => setRows((p) => (p.length > 1 ? p.filter((x) => x.key !== r.key) : blank(1)))} />
                </View>
                <Tick title="Ticked at first" on={r.isDefault} onPress={() => set(r.key, { isDefault: !r.isDefault })} />
              </View>
            ))}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button kind="soft" icon="add" title="Another add-on" disabled={rows.length >= MAX} onPress={() => setRows((p) => [...p, ...blank(1)])} style={{ flexGrow: 1 }} />
              <Button kind="outline" icon="clipboard-outline" title="Paste a list" disabled={filled.length >= MAX} onPress={() => setPasting(true)} style={{ flexGrow: 1 }} />
            </View>
          </Card>
        </>
      )}
      <Txt v="heading">Which dishes?</Txt>
      <Segments label="Show" value={food} onChange={setFood} options={[{ id: 'all', label: 'Veg and non-veg' }, { id: 'veg', label: 'Only veg' }, { id: 'nonveg', label: 'Only non-veg' }]} />
      <Card>
        {offered.length === 0 && <Txt color="muted">No dishes to show.</Txt>}
        {(menu?.categories ?? []).map((x) => {
          const mine = offered.filter((d) => d.categoryId === x.id);
          const on = mine.filter((d) => chosen.has(d.id)).length;
          if (mine.length === 0) return null;
          return (
            <View key={x.id}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1 }}><Tick raw title={x.name} sub={`${on} of ${mine.length}`} on={on === mine.length} part={on > 0 && on < mine.length} onPress={() => toggle(mine.map((d) => d.id), on < mine.length)} /></View>
                <Tap onPress={() => setOpen(open === x.id ? null : x.id)} accessibilityLabel={`Dishes of ${x.name}`} accessibilityState={{ expanded: open === x.id }} style={{ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name={open === x.id ? 'chevron-up' : 'chevron-down'} size={20} color={c.muted} />
                </Tap>
              </View>
              {open === x.id && <View style={{ paddingLeft: space.xl }}>{mine.map((d) => <Tick key={d.id} raw title={d.name} sub={!removing && has.has(d.id) ? 'Has it already' : undefined} on={chosen.has(d.id)} onPress={() => toggle([d.id], !chosen.has(d.id))} />)}</View>}
            </View>
          );
        })}
      </Card>
      {!removing && already > 0 && (
        <Pick label={already === 1 ? '1 dish already has this group' : `${already} dishes already have this group`} value={same} onChange={setSame}
          options={[{ id: 'update', label: 'Update it, and keep its other add-ons' }, { id: 'replace', label: 'Make it exactly like this' }, { id: 'skip', label: 'Leave it as it is' }]} />
      )}
      <PasteSheet open={pasting} onClose={() => setPasting(false)} onText={paste} hint="Copy two columns from a spreadsheet: name and price. For example: Extra cheese 30" />
    </Screen>
  );
}
