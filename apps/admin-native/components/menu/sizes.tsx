/** The sizes of one dish. Each change is saved at once, as on the website. */
import { useState } from 'react';
import { Switch, View } from 'react-native';
import { Button, Card, Field, Row, Toggle, Txt, useFeedback } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { money } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { t } from '@/lib/i18n';
import { saidBy } from '@/lib/menu';
import { amountOf, refusedFields, typedAmount, type Dish } from '@/lib/menu-rules';
import { useLoad } from '@/lib/use-load';
import { space, useTheme } from '@/lib/theme';
import { FormSheet } from './parts';

interface Size { id: string; name: string; price: number; isDefault: boolean; isAvailable: boolean }

export function LoadFailed({ error, retry }: { error: ApiError; retry: () => void }) {
  return <View style={{ gap: space.sm }}><Txt color="danger">{error.message}</Txt><Button small kind="outline" icon="refresh" title="Try again" onPress={retry} style={{ minHeight: 48 }} /></View>;
}

export function Sizes({ dish, onChanged }: { dish: Dish; onChanged: () => Promise<void> }) {
  const { c } = useTheme();
  const { ask, toast } = useFeedback();
  const base = `/api/admin/menu/items/${dish.id}/variants`;
  const load = useLoad<Size[]>(base);
  const sizes = load.data ?? [];
  const [form, setForm] = useState<{ was: Size | null; name: string; price: string; isDefault: boolean; isAvailable: boolean } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /** True when it was saved. */
  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setFailed(null);
    try { await work(); await Promise.all([load.reload(), onChanged()]); return true; } catch (e) {
      if (e instanceof ApiError) setErrors(refusedFields(e.body));
      if (form) { haptic.refused(); setFailed(saidBy(e)); } else toast(saidBy(e), 'danger');
      return false;
    } finally { setBusy(false); }
  }
  const open = (was: Size | null) => { setErrors({}); setFailed(null); setForm({ was, name: was?.name ?? '', price: was ? String(was.price) : '', isDefault: was?.isDefault ?? sizes.length === 0, isAvailable: was?.isAvailable ?? true }); };
  const price = amountOf(form?.price ?? '');
  const was = form?.was;
  const dirty = !!form && (was ? form.name.trim() !== was.name || price !== was.price || form.isDefault !== was.isDefault || form.isAvailable !== was.isAvailable : !!(form.name.trim() || form.price));

  async function save() {
    if (!form || price === null) return;
    const json = { name: form.name.trim(), price, isDefault: form.isDefault, isAvailable: form.isAvailable };
    if (await run(() => (was ? api(`${base}/${was.id}`, { method: 'PATCH', json }) : api(base, { json: { ...json, sortOrder: sizes.length } })))) { toast('Saved'); setForm(null); }
  }
  async function remove() {
    if (!was || (await ask({ title: `Delete the size ${was.name}?`, body: 'Past orders keep the size they were ordered with.', yes: 'Delete the size', no: 'Keep it', danger: true })) === null) return;
    if (await run(() => api(`${base}/${was.id}`, { method: 'DELETE' }))) { toast('Deleted'); setForm(null); }
  }
  const have = new Set(sizes.map((s) => s.name.toLowerCase()));
  const suggested = dish.suggestedSizes.filter((n) => !have.has(n.toLowerCase()));
  async function suggest() {
    // Hidden until they have a price.
    const ok = await run(async () => {
      for (const [i, name] of suggested.entries()) await api(base, { json: { name, price: 0, isAvailable: false, isDefault: sizes.length === 0 && i === 0, sortOrder: sizes.length + i } });
    });
    if (ok) toast('Sizes added. Set the prices, then switch them on.');
    else await load.reload(); // some may be saved
  }

  return (
    <Card>
      <Txt v="heading">Sizes</Txt>
      <Txt v="small" color="muted">The customer picks one, and its price replaces the price of the dish. Changes here are saved at once.</Txt>
      {load.data === undefined && load.error && <LoadFailed error={load.error} retry={() => void load.refresh()} />}
      {load.data?.length === 0 && <Txt color="muted">No sizes. The dish has one price.</Txt>}
      {sizes.map((s) => (
        <View key={s.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <View style={{ flex: 1 }}><Row raw title={s.name} sub={`${money(s.price)}${s.isDefault ? ` · ${t('Chosen first')}` : ''}`} onPress={() => open(s)} /></View>
          <Switch value={s.isAvailable} disabled={busy} accessibilityLabel={`${s.name} is available`} trackColor={{ true: c.success, false: c.border }} thumbColor="#fff" style={{ minHeight: 48 }}
            onValueChange={(isAvailable) => { haptic[isAvailable ? 'on' : 'off'](); void run(() => api(`${base}/${s.id}`, { method: 'PATCH', json: { isAvailable } })); }} />
        </View>
      ))}
      <Button kind="soft" icon="add" title="Add a size" disabled={busy || !load.data} onPress={() => open(null)} />
      {load.data && suggested.length > 0 && <Button kind="plain" icon="sparkles-outline" title={`Suggest sizes: ${suggested.join(', ')}`} busy={busy && !form} onPress={() => void suggest()} />}
      <FormSheet open={!!form} title={was ? 'Edit the size' : 'New size'} dirty={dirty} busy={busy} error={failed} canSave={dirty && !!form?.name.trim() && price !== null} onSave={() => void save()} onClose={() => setForm(null)}>
        {form && (
          <>
            <Field label="Name" value={form.name} maxLength={80} placeholder="For example Full" error={errors.name} onChangeText={(name) => setForm({ ...form, name })} />
            <Field label="Price (₹)" value={form.price} keyboardType="decimal-pad" error={errors.price} onChangeText={(v) => setForm({ ...form, price: typedAmount(v) })} />
            <Toggle title="Chosen first" sub="Ticked when the customer opens the dish" value={form.isDefault} onChange={(isDefault) => setForm({ ...form, isDefault })} />
            <Toggle title="Available" value={form.isAvailable} onChange={(isAvailable) => setForm({ ...form, isAvailable })} />
            {was && <Button kind="plain" icon="trash-outline" title="Delete this size" disabled={busy} onPress={() => void remove()} />}
          </>
        )}
      </FormSheet>
    </Card>
  );
}
