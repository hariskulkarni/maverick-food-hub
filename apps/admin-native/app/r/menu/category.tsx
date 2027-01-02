import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Card, Empty, Field, Row, Screen, Txt, useFeedback } from '@/components/ui';
import { CategoryBadge } from '@/components/menu/category-badge';
import { MergeSheet } from '@/components/menu/merge-sheet';
import { useUnsaved } from '@/components/menu/parts';
import { PhotoField } from '@/components/menu/photo-field';
import { api, ApiError } from '@/lib/api';
import { saidBy, useMenu } from '@/lib/menu';
import { dishCount, refusalReason, refusedFields, type Category, type Menu } from '@/lib/menu-rules';

export default function CategoryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { load, menu } = useMenu();
  const category = menu?.categories.find((x) => x.id === id);
  if (menu && category) return <CategoryForm menu={menu} category={category} reload={load.reload} />;
  return <Screen title="Category" back load={load}>{menu && <Empty icon="albums-outline" title="This category is not on the menu any more" body="Someone may have deleted it, or you changed the branch." />}</Screen>;
}

function CategoryForm({ menu, category: x, reload }: { menu: Menu; category: Category; reload: () => Promise<void> }) {
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const [edits, setEdits] = useState<{ name?: string; imageUrl?: string }>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [merge, setMerge] = useState<'merge' | 'delete' | null>(null);
  const name = edits.name ?? x.name;
  const imageUrl = edits.imageUrl ?? x.imageUrl ?? '';
  const patch = { ...(name.trim() !== x.name ? { name: name.trim() } : {}), ...(imageUrl !== (x.imageUrl ?? '') ? { imageUrl } : {}) };
  const dirty = Object.keys(patch).length > 0;
  const leave = useUnsaved(dirty || sending);
  const dishes = menu.dishes.filter((d) => d.categoryId === x.id).length;

  async function run(work: () => Promise<string>, then?: () => void) {
    setBusy(true);
    setErrors({});
    try { toast(await work()); if (then) leave(then); else await reload(); } catch (e) {
      if (e instanceof ApiError) setErrors(refusalReason(e.body) === 'name_taken' ? { name: e.message } : refusedFields(e.body));
      toast(saidBy(e), 'danger');
    } finally { setBusy(false); }
  }
  const save = () => run(async () => { await api(`/api/admin/menu/categories/${x.id}`, { method: 'PATCH', json: patch }); return 'Saved'; }, () => router.back());
  async function switchAll(isActive: boolean) {
    const yes = await ask({
      title: isActive ? `Switch on ${x.name} with all its dishes?` : `Switch off ${x.name} with all its dishes?`, danger: !isActive,
      body: isActive ? 'Dishes that are sold out now become available too.' : 'Customers cannot order any of them until you switch them on again.',
      yes: isActive ? 'Switch all on' : 'Switch all off', no: 'Leave it',
    });
    if (yes === null) return;
    await run(async () => {
      const r = await api<{ itemCount: number }>(`/api/admin/menu/categories/${x.id}/toggle`, { json: { isActive, cascadeItems: true } });
      return isActive ? `Switched on with ${dishCount(r.itemCount)}` : `Switched off with ${dishCount(r.itemCount)}`;
    });
  }
  const duplicate = () => run(async () => `Added ${(await api<{ name: string }>('/api/admin/menu/duplicate', { json: { branchId: menu.branchId, categoryId: x.id } })).name}. It is switched off until you turn it on.`);
  async function remove() {
    if (dishes > 0) { setMerge('delete'); return; }
    if ((await ask({ title: `Delete the category ${x.name}?`, body: 'It has no dishes.', yes: 'Delete the category', no: 'Keep it', danger: true })) === null) return;
    await run(async () => { await api(`/api/admin/menu/categories/${x.id}`, { method: 'DELETE' }); return 'Deleted'; }, () => router.back());
  }
  const open = (pathname: '/r/menu/category-hours' | '/r/menu/add-many' | '/r/menu/bulk-edit' | '/r/menu/import') =>
    router.push({ pathname, params: pathname === '/r/menu/category-hours' ? { id: x.id } : { category: x.id } });
  const unless = (f: () => void) => () => { if (!busy) f(); };

  return (
    <Screen title="Category" sub={dishCount(dishes)} back footer={<Button title="Save changes" busy={busy} disabled={!dirty || sending || !name.trim()} onPress={() => void save()} />}>
      <PhotoField value={imageUrl} folder="categories" onChange={(v) => setEdits((e) => ({ ...e, imageUrl: v }))} onBusy={setSending} />
      <Field label="Name" value={name} maxLength={120} error={errors.name} onChangeText={(v) => { setErrors({}); setEdits((e) => ({ ...e, name: v })); }} />
      <CategoryBadge category={x} />
      <Card>
        <Row icon="time-outline" title="Hours" sub={x.scheduleEnabled ? 'On only at set hours' : 'On whenever it is switched on'} onPress={() => open('/r/menu/category-hours')} />
        <Row icon="duplicate-outline" title="Add many dishes here" onPress={() => open('/r/menu/add-many')} />
        {!menu.novaryq && <Row icon="cloud-upload-outline" title="Upload dishes here" sub="From Excel or CSV" onPress={() => open('/r/menu/import')} />}
        {dishes > 0 && <Row icon="create-outline" title="Edit all its dishes" sub="Price, category and more" onPress={() => open('/r/menu/bulk-edit')} />}
      </Card>
      <Card>
        <Row icon="eye-outline" title="Switch on with all dishes" onPress={unless(() => void switchAll(true))} />
        <Row icon="eye-off-outline" title="Switch off with all dishes" onPress={unless(() => void switchAll(false))} />
        <Row icon="copy-outline" title="Duplicate" sub="A switched off copy with its dishes" onPress={unless(() => void duplicate())} />
        {menu.categories.length > 1 && <Row icon="git-merge-outline" title="Merge into another category" onPress={unless(() => setMerge('merge'))} />}
        <Row icon="trash-outline" tone="danger" title="Delete" sub={dishes > 0 ? 'Its dishes move to another category' : 'Asks first'} onPress={unless(() => void remove())} />
      </Card>
      {dirty && <Txt v="small" color="muted">The name or the photo is not saved yet.</Txt>}
      <MergeSheet open={merge} menu={menu} category={x} dishes={dishes} onClose={() => setMerge(null)} onDone={(n) => { setMerge(null); toast(`Moved ${dishCount(n)}. You can undo this in History.`); leave(() => router.back()); }} />
    </Screen>
  );
}
