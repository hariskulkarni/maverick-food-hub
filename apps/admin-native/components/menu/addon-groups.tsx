/** The add-on groups of one dish and their options. Each change is saved at once, as on the website. */
import { useState } from 'react';
import { Switch, View } from 'react-native';
import { Button, Card, Field, IconButton, Row, Toggle, Txt, useFeedback } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { money } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { t } from '@/lib/i18n';
import { saidBy } from '@/lib/menu';
import { amountOf, refusedFields, typedAmount, typedWhole } from '@/lib/menu-rules';
import { useLoad } from '@/lib/use-load';
import { space, useTheme } from '@/lib/theme';
import { FormSheet } from './parts';
import { LoadFailed } from './sizes';

interface Option { id: string; name: string; priceDelta: number; isAvailable: boolean }
interface Group { id: string; name: string; minSelect: number; maxSelect: number; required: boolean; options: Option[] }
type Form =
  | { kind: 'group'; was: Group | null; name: string; least: string; most: string; required: boolean }
  | { kind: 'option'; group: Group; was: Option | null; name: string; price: string; isAvailable: boolean };

const rule = (g: Group) => {
  const least = g.required ? Math.max(1, g.minSelect) : g.minSelect;
  return least === 0 ? `Optional, up to ${g.maxSelect}` : least === g.maxSelect ? `Must choose ${least}` : `Must choose ${least} to ${g.maxSelect}`;
};

export function AddonGroups({ dishId, onChanged }: { dishId: string; onChanged: () => Promise<void> }) {
  const { c } = useTheme();
  const { ask, toast } = useFeedback();
  const base = `/api/admin/menu/items/${dishId}/modifier-groups`;
  const load = useLoad<Group[]>(base);
  const groups = load.data ?? [];
  const [form, setForm] = useState<Form | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setFailed(null);
    try { await work(); await Promise.all([load.reload(), onChanged()]); return true; } catch (e) {
      if (e instanceof ApiError) setErrors(refusedFields(e.body));
      if (form) { haptic.refused(); setFailed(saidBy(e)); } else toast(saidBy(e), 'danger');
      return false;
    } finally { setBusy(false); }
  }
  const openGroup = (was: Group | null) => { setErrors({}); setFailed(null); setForm({ kind: 'group', was, name: was?.name ?? '', least: String(was?.minSelect ?? 0), most: String(was?.maxSelect ?? 1), required: was?.required ?? false }); };
  const openOption = (group: Group, was: Option | null) => { setErrors({}); setFailed(null); setForm({ kind: 'option', group, was, name: was?.name ?? '', price: was ? String(was.priceDelta) : '', isAvailable: was?.isAvailable ?? true }); };

  // An extra price saved by an import may be below zero; this form cannot type that, so it is left alone unless changed.
  const oldPrice = form?.kind === 'option' && !!form.was && form.price === String(form.was.priceDelta);
  const price = form?.kind === 'option' ? (form.price === '' ? 0 : amountOf(form.price)) : null;
  const dirty = !form ? false : form.kind === 'group'
    ? form.was ? form.name.trim() !== form.was.name || Number(form.least) !== form.was.minSelect || Number(form.most) !== form.was.maxSelect || form.required !== form.was.required : !!form.name.trim()
    : form.was ? form.name.trim() !== form.was.name || !oldPrice || form.isAvailable !== form.was.isAvailable : !!(form.name.trim() || form.price);
  const canSave = dirty && !!form?.name.trim() && (form.kind === 'group' ? form.least !== '' && Number(form.most) >= 1 : oldPrice || price !== null);

  async function save() {
    if (!form) return;
    const name = form.name.trim();
    const ok = await run(() => {
      if (form.kind === 'group') {
        const json = { name, minSelect: Number(form.least), maxSelect: Number(form.most), required: form.required };
        return form.was ? api(`${base}/${form.was.id}`, { method: 'PATCH', json }) : api(base, { json: { ...json, sortOrder: groups.length } });
      }
      const json = { name, ...(oldPrice ? {} : { priceDelta: price }), isAvailable: form.isAvailable };
      const options = `${base}/${form.group.id}/options`;
      return form.was ? api(`${options}/${form.was.id}`, { method: 'PATCH', json }) : api(options, { json: { ...json, sortOrder: form.group.options.length } });
    });
    if (ok) { toast('Saved'); setForm(null); }
  }
  async function remove() {
    if (!form?.was) return;
    const group = form.kind === 'group';
    const yes = await ask({ title: group ? `Delete the group ${form.was.name}?` : `Delete the add-on ${form.was.name}?`, body: group ? 'The group and all its add-ons are removed from this dish. Past orders keep what was ordered.' : 'Past orders keep what was ordered.', yes: group ? 'Delete the group' : 'Delete the add-on', no: 'Keep it', danger: true });
    if (yes === null) return;
    const path = form.kind === 'group' ? `${base}/${form.was.id}` : `${base}/${form.group.id}/options/${form.was.id}`;
    if (await run(() => api(path, { method: 'DELETE' }))) { toast('Deleted'); setForm(null); }
  }

  return (
    <Card>
      <Txt v="heading">Add-ons</Txt>
      <Txt v="small" color="muted">Extras such as toppings, in groups. Changes here are saved at once.</Txt>
      {load.data === undefined && load.error && <LoadFailed error={load.error} retry={() => void load.refresh()} />}
      {load.data?.length === 0 && <Txt color="muted">No add-ons yet.</Txt>}
      {groups.map((g) => (
        <View key={g.id} style={{ borderTopWidth: 1, borderTopColor: c.border, paddingTop: space.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1 }}><Txt v="strong" translate="no">{g.name}</Txt><Txt v="small" color="muted">{rule(g)}</Txt></View>
            <IconButton icon="create-outline" label={`Edit the group ${g.name}`} onPress={() => openGroup(g)} />
          </View>
          {g.options.map((o) => (
            <View key={o.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <View style={{ flex: 1 }}><Row raw title={o.name} sub={o.priceDelta === 0 ? t('Free') : `+ ${money(o.priceDelta)}`} onPress={() => openOption(g, o)} /></View>
              <Switch value={o.isAvailable} disabled={busy} accessibilityLabel={`${o.name} is available`} trackColor={{ true: c.success, false: c.border }} thumbColor="#fff" style={{ minHeight: 48 }}
                onValueChange={(isAvailable) => { haptic[isAvailable ? 'on' : 'off'](); void run(() => api(`${base}/${g.id}/options/${o.id}`, { method: 'PATCH', json: { isAvailable } })); }} />
            </View>
          ))}
          {g.options.length === 0 && <Txt v="small" color="warning">This group is empty. Add its first add-on.</Txt>}
          <Button small kind="plain" icon="add" title="Add an add-on" disabled={busy} onPress={() => openOption(g, null)} style={{ alignSelf: 'flex-start', minHeight: 48 }} />
        </View>
      ))}
      <Button kind="soft" icon="add" title="Add a group" disabled={busy || !load.data} onPress={() => openGroup(null)} />
      <FormSheet open={!!form} title={form?.kind === 'option' ? (form.was ? 'Edit the add-on' : 'New add-on') : form?.was ? 'Edit the group' : 'New group'} dirty={dirty} busy={busy} error={failed} canSave={canSave} onSave={() => void save()} onClose={() => setForm(null)}>
        {form && <Field label="Name" value={form.name} maxLength={80} placeholder={form.kind === 'group' ? 'For example Extra toppings' : 'For example Extra cheese'} error={errors.name} onChangeText={(name) => setForm({ ...form, name })} />}
        {form?.kind === 'group' && (
          <>
            <Toggle title="Must choose" sub="The customer cannot skip this group" value={form.required} onChange={(required) => setForm({ ...form, required })} />
            <View style={{ flexDirection: 'row', gap: space.md }}>
              <View style={{ flex: 1 }}><Field label="Choose at least" value={form.least} keyboardType="number-pad" maxLength={2} error={errors.minSelect} onChangeText={(v) => setForm({ ...form, least: typedWhole(v) })} /></View>
              <View style={{ flex: 1 }}><Field label="Choose at most" value={form.most} keyboardType="number-pad" maxLength={2} error={errors.maxSelect} onChangeText={(v) => setForm({ ...form, most: typedWhole(v) })} /></View>
            </View>
          </>
        )}
        {form?.kind === 'option' && (
          <>
            <Field label="Extra price (₹)" value={form.price} keyboardType="decimal-pad" hint="Leave it empty if it is free." error={errors.priceDelta} onChangeText={(v) => setForm({ ...form, price: typedAmount(v) })} />
            <Toggle title="Available" value={form.isAvailable} onChange={(isAvailable) => setForm({ ...form, isAvailable })} />
          </>
        )}
        {form?.was && <Button kind="plain" icon="trash-outline" title={form.kind === 'group' ? 'Delete this group' : 'Delete this add-on'} disabled={busy} onPress={() => void remove()} />}
      </FormSheet>
    </Card>
  );
}
