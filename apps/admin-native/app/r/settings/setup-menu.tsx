import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Field, Screen, Txt } from '@/components/ui';
import { Note, Pick, Tick, VegMark } from '@/components/menu/parts';
import { useSave } from '@/components/settings/form';
import { useSetup } from '@/components/settings/setup';
import { api } from '@/lib/api';
import { dishCount, typedAmount, amountOf } from '@/lib/menu-rules';
import { space } from '@/lib/theme';

const PATH = '/api/admin/onboarding/menu-template';
interface Item { include: boolean; name: string; price: string; category: string; isVeg: boolean }
interface Option { kind: string; value: string; name?: string; category?: string }
interface Preview { branch: { name: string }; entries: unknown[]; questions: { key: string; kind: string; name: string; category: string; options: Option[]; answer?: string }[]; check: string }
// The questions of a menu import that a sample menu can raise; the larger list is in components/menu/import-review.
const label = (o: Option, kind: string) => (o.kind === 'use' ? (kind === 'category' ? `Use the category ${o.name}` : `Yes, it is ${o.name}`) : o.kind === 'move' ? `Move it from ${o.category}` : o.kind === 'veg' ? 'Veg' : o.kind === 'nonveg' ? 'Non-veg' : o.kind === 'skip' ? 'Leave out' : o.kind === 'new' ? (kind === 'category' ? 'Make a new category' : 'Add as new') : o.name ?? o.value);

export default function SampleMenu() {
  const load = useSetup();
  const templates = load.data?.menuTemplates ?? [];
  const [id, setId] = useState<string | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const { busy, save } = useSave(!!id);
  const template = templates.find((t) => t.id === id);
  const wrong = (r: Item) => (!r.include ? null : !r.name.trim() ? 'Give the dish a name.' : !r.category.trim() ? 'Give the category a name.' : Number(amountOf(r.price)) > 0 ? null : 'Type a price above ₹0.');
  const count = items.filter((r) => r.include).length;
  const body = { templateId: id, selections: items.map((r, index) => ({ index, include: r.include, name: r.name, price: amountOf(r.price) || 0, category: r.category })) };
  const change = (i: number, p: Partial<Item>) => { setItems((all) => all.map((r, n) => (n === i ? { ...r, ...p } : r))); setPreview(null); };
  const choose = (t: string) => { setId(t); setItems(templates.find((x) => x.id === t)!.items.map((x) => ({ include: true, name: x.name, price: String(x.price), category: x.category, isVeg: x.isVeg }))); setPreview(null); setAnswers({}); setOpen(null); };
  const check = (next: Record<string, string>) => save(async () => setPreview(await api<Preview>(PATH, { json: { ...body, answers: next, want: 'preview' }, timeoutMs: 60_000 })), 'Checked. Nothing is saved yet.', 'stay');
  const answer = (key: string, value: string) => { const next = { ...answers, [key]: value }; setAnswers(next); void check(next); };
  const left = preview?.questions.filter((q) => !(answers[q.key] ?? q.answer)).length ?? 0;

  return (
    <Screen title="Start from a sample menu" back load={load} footer={id && (preview
      ? <Button title={left ? (left === 1 ? '1 choice left' : `${left} choices left`) : `Save ${dishCount(preview.entries.length)}`} busy={busy} disabled={left > 0 || !preview.entries.length} onPress={() => void save(() => api(PATH, { json: { ...body, answers, check: preview.check }, timeoutMs: 120_000 }), 'The dishes are on your menu')} />
      : <Button title={`Check ${dishCount(count)}`} busy={busy} disabled={!count || items.some(wrong)} onPress={() => void check(answers)} />)}>
      <Card>
        <Pick label="Kind of food" value={id} options={templates.map((t) => ({ id: t.id, label: t.title, sub: t.blurb }))} onChange={choose} />
      </Card>
      {template && <Note>These are samples, not your dishes. Take away what you do not cook, and set your own names and prices.</Note>}
      {preview && (
        <Card style={{ gap: space.md }}>
          <Txt v="heading">{`Goes to the menu of ${preview.branch.name}`}</Txt>
          {preview.questions.map((q) => <Pick key={q.key} label={q.name || q.category} value={answers[q.key] ?? q.answer ?? null} options={q.options.map((o) => ({ id: o.value, label: label(o, q.kind) }))} disabled={busy} onChange={(v) => answer(q.key, v)} />)}
          {!preview.questions.length && <Txt color="muted">Everything is clear. You can save.</Txt>}
        </Card>
      )}
      {items.map((r, i) => (
        <Card key={`${id}-${i}`}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <VegMark veg={r.isVeg} />
            <View style={{ flex: 1 }}><Tick raw title={r.name || '-'} sub={`₹${r.price} · ${r.category}`} on={r.include} onPress={() => change(i, { include: !r.include })} /></View>
            {r.include && <Button small kind="plain" title={open === i ? 'Close' : 'Change'} style={{ minHeight: 48 }} onPress={() => setOpen(open === i ? null : i)} />}
          </View>
          {wrong(r) && <Txt v="small" color="danger">{wrong(r)}</Txt>}
          {open === i && r.include && (
            <View style={{ gap: space.md }}>
              <Field label="Name" value={r.name} maxLength={120} onChangeText={(name) => change(i, { name })} />
              <Field label="Price (₹)" value={r.price} keyboardType="decimal-pad" maxLength={8} onChangeText={(t) => change(i, { price: typedAmount(t) })} />
              <Field label="Category" value={r.category} maxLength={80} onChangeText={(category) => change(i, { category })} />
            </View>
          )}
        </Card>
      ))}
    </Screen>
  );
}
