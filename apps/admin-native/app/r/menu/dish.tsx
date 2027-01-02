import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Card, Empty, Field, Row, Screen, Toggle, Txt, useFeedback } from '@/components/ui';
import { AddonGroups } from '@/components/menu/addon-groups';
import { deletedText, type Cascaded } from '@/components/menu/delete-dish';
import { Note, Pick, Segments, useUnsaved, VegChoice } from '@/components/menu/parts';
import { PhotoField } from '@/components/menu/photo-field';
import { Sizes } from '@/components/menu/sizes';
import { api, ApiError } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { saidBy, useMenu } from '@/lib/menu';
import { amountOf, refusalReason, refusedFields, typedAmount, typedWhole, vegDoubt, type Dish, type Menu } from '@/lib/menu-rules';
import { markOf } from '@/lib/menu-veg-mark';

export default function DishScreen() {
  const { id, category } = useLocalSearchParams<{ id?: string; category?: string }>();
  const { load, menu } = useMenu();
  const dish = menu?.dishes.find((d) => d.id === id);
  if (menu?.branchId && (dish || !id)) return <DishForm key={id ?? 'new'} menu={menu} dish={dish} category={category} reload={load.reload} />;
  return <Screen title="Dish" back load={load}>{menu && <Empty icon="restaurant-outline" title="This dish is not on the menu any more" body="Someone may have deleted it, or you changed the branch." />}</Screen>;
}

interface Form { name: string; description: string; price: string; categoryId: string; isVeg: boolean | null; spicyLevel: number; prepTimeMin: string; isAvailable: boolean; isPopular: boolean; isRecommended: boolean; imageUrl: string }

function DishForm({ menu, dish, category, reload }: { menu: Menu; dish?: Dish; category?: string; reload: () => Promise<void> }) {
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const start: Form = dish
    ? { ...dish, description: dish.description ?? '', price: String(dish.price), prepTimeMin: String(dish.prepTimeMin), imageUrl: dish.imageUrl ?? '' }
    : { name: '', description: '', price: '', categoryId: category ?? menu.categories[0]?.id ?? '', isVeg: null, spicyLevel: 0, prepTimeMin: '20', isAvailable: true, isPopular: false, isRecommended: false, imageUrl: '' };
  // Only what was touched here is kept and sent, so a change made elsewhere meanwhile shows, and is not undone.
  const [edits, setEdits] = useState<Partial<Form>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const data = { ...start, ...edits };
  const fields: (keyof Form)[] = ['name', 'description', 'price', 'categoryId', 'isVeg', 'spicyLevel', 'prepTimeMin', 'isAvailable', 'isPopular', 'isRecommended', 'imageUrl'];
  const changed = fields.filter((k) => (k === 'price' ? amountOf(data.price) !== amountOf(start.price) || (!data.price && !!start.price) : data[k] !== start[k]));
  const dirty = changed.length > 0;
  const leave = useUnsaved(dirty || sending);
  const set = (patch: Partial<Form>) => {
    setEdits((e) => ({ ...e, ...patch }));
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !(k in patch))));
  };
  const isVeg = markOf(data.isVeg, data.name, menu.categories.find((c) => c.id === data.categoryId)?.name);
  const price = amountOf(data.price);
  const prep = Number(data.prepTimeMin);
  const locked = !!dish?.locked;
  const priceLocked = locked && !menu.novaryq?.allowPriceOverride;

  async function save() {
    const wrong: Record<string, string> = {
      ...(data.name.trim() ? {} : { name: 'Enter a name.' }),
      ...(price === null || (!dish && price === 0) ? { price: 'Enter a price, for example 180 or 99.50.' } : {}),
      ...(prep >= 1 && prep <= 180 ? {} : { prepTimeMin: 'Enter 1 to 180 minutes.' }),
      ...(isVeg === null ? { isVeg: 'Choose veg or non-veg. Egg counts as non-veg.' } : {}),
    };
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) { haptic.refused(); return; }
    const doubt = vegDoubt([{ name: data.name, isVeg }]);
    if (doubt && (await ask({ title: 'Is it really veg?', body: doubt, yes: 'Save as veg', no: 'Go back', danger: true })) === null) return;
    setBusy(true);
    try {
      const all = { ...Object.fromEntries(fields.map((k) => [k, data[k]])), name: data.name.trim(), price, prepTimeMin: prep, isVeg, imageUrl: data.imageUrl || null };
      if (dish) {
        await api(`/api/admin/menu/items/${dish.id}`, { method: 'PATCH', json: Object.fromEntries(Object.entries(all).filter(([k]) => changed.includes(k as keyof Form))) });
        toast('Saved');
        await reload();
        leave(() => router.back());
      } else {
        const made = await api<{ id: string }>('/api/admin/menu/items', { json: { ...all, branchId: menu.branchId } });
        toast('Added. You can now add sizes, add-ons and hours.');
        await reload();
        leave(() => router.replace({ pathname: '/r/menu/dish', params: { id: made.id } }));
      }
    } catch (e) {
      if (e instanceof ApiError) {
        const refused = refusedFields(e.body);
        setErrors(e.status === 409 && !refusalReason(e.body) ? { name: e.message } : refused);
      }
      toast(saidBy(e), 'danger');
    } finally { setBusy(false); }
  }

  async function duplicate() {
    setBusy(true);
    try {
      const r = await api<{ name: string }>('/api/admin/menu/duplicate', { json: { branchId: menu.branchId, itemId: dish!.id } });
      toast(`Added ${r.name}. It is hidden from customers until you make it available.`);
      await reload();
    } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(false); }
  }

  async function remove() {
    const d = dish!;
    const yes = await ask({
      title: `Delete the dish ${d.name}?`, yes: 'Delete the dish', no: 'Keep it', danger: true,
      body: 'This cannot be undone. Past orders and invoices keep the name and price of the dish. Combos with this dish are switched off, and free gift rules for it are removed. To stop selling it for now, mark it sold out instead.',
    });
    if (yes === null) return;
    setBusy(true);
    try {
      const r = await api<{ name: string; cascaded: Cascaded }>(`/api/admin/menu/items/${d.id}`, { method: 'DELETE' });
      toast(deletedText(`Deleted the dish ${r.name}`, r.cascaded));
      leave(() => router.back());
    } catch (e) {
      setBusy(false);
      if (e instanceof ApiError && e.status === 409 && refusalReason(e.body) === 'fk_in_use') {
        if ((await ask({ title: 'It cannot be deleted', body: 'Something else still uses this dish. Hide it from customers instead?', yes: 'Hide it', no: 'Leave it' })) === null) return;
        try {
          await api('/api/admin/menu/items/bulk', { json: { ids: [d.id], patch: { isAvailable: false } } });
          toast('Hidden from customers');
          await reload();
        } catch (e2) { toast(saidBy(e2), 'danger'); }
        return;
      }
      toast(saidBy(e), 'danger');
    }
  }

  return (
    <Screen title={dish ? 'Edit dish' : 'New dish'} back
      footer={<Button title={dish ? 'Save changes' : 'Add the dish'} busy={busy} disabled={sending || !dirty} onPress={() => void save()} />}>
      {locked && <Note tone="info">{priceLocked ? 'Name, price and availability of this dish are managed in Novaryq and sync here automatically.' : 'Name and availability of this dish are managed in Novaryq and sync here automatically.'}</Note>}
      <PhotoField value={data.imageUrl} folder="menu-items" onChange={(imageUrl) => set({ imageUrl })} onBusy={setSending} />
      {errors.imageUrl ? <Txt v="small" color="danger">{errors.imageUrl}</Txt> : null}
      <Field label="Name" value={data.name} maxLength={120} editable={!locked} error={errors.name} onChangeText={(name) => set({ name })} autoFocus={!dish} />
      <Field label="Description" value={data.description} multiline error={errors.description} onChangeText={(description) => set({ description })} placeholder="What is in it? Any allergens?" />
      <Field label="Price (₹)" value={data.price} keyboardType="decimal-pad" editable={!priceLocked} error={errors.price} onChangeText={(v) => set({ price: typedAmount(v) })}
        hint={dish?.variants.length ? 'This dish has sizes. Customers pay the price of the size.' : undefined} />
      <VegChoice value={isVeg} name={data.name} onChange={(v) => set({ isVeg: v })} />
      {errors.isVeg ? <Txt v="small" color="danger">{errors.isVeg}</Txt> : null}
      <Pick label="Category" value={data.categoryId} error={errors.categoryId} options={menu.categories.map((c) => ({ id: c.id, label: c.name, raw: true }))} onChange={(categoryId) => set({ categoryId })} />
      <Field label="Prep time (minutes)" value={data.prepTimeMin} keyboardType="number-pad" maxLength={3} error={errors.prepTimeMin} onChangeText={(v) => set({ prepTimeMin: typedWhole(v) })} />
      <Segments label="Spicy level" value={data.spicyLevel} options={[{ id: 0, label: 'Mild' }, { id: 1, label: 'Spicy' }, { id: 2, label: 'Hot' }, { id: 3, label: 'Very hot' }]} onChange={(spicyLevel) => set({ spicyLevel })} />
      <Card>
        <Toggle title="Available" sub={data.isAvailable ? 'Customers can order it' : 'Sold out: customers cannot order it'} value={data.isAvailable} disabled={locked} onChange={(isAvailable) => set({ isAvailable })} />
        <Toggle title="Popular" value={data.isPopular} onChange={(isPopular) => set({ isPopular })} />
        <Toggle title="Recommended" value={data.isRecommended} onChange={(isRecommended) => set({ isRecommended })} />
      </Card>
      {dish ? (
        <>
          <Sizes dish={dish} onChanged={reload} />
          <AddonGroups dishId={dish.id} onChanged={reload} />
          <Card>
            <Row icon="time-outline" title="Hours of this dish" sub="Serve it only on some days or hours" onPress={() => router.push({ pathname: '/r/menu/dish-hours', params: { id: dish.id, name: dish.name } })} />
            <Row icon="copy-outline" title="Duplicate" sub="A hidden copy with sizes and add-ons" onPress={() => { if (!busy) void duplicate(); }} />
            <Row icon="trash-outline" tone="danger" title="Delete" sub="Asks first" onPress={() => { if (!busy) void remove(); }} />
          </Card>
        </>
      ) : <Txt v="small" color="muted">Sizes, add-ons and hours come after the dish is added.</Txt>}
    </Screen>
  );
}
