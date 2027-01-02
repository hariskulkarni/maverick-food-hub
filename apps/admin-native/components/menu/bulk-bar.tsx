/** What can be done with the selected dishes. */
import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Row, Sheet, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { saidBy, setPicked } from '@/lib/menu';
import { dishCount, type Menu } from '@/lib/menu-rules';
import { deletedText, type Cascaded } from './delete-dish';
import { space } from '@/lib/theme';

export function BulkBar({ menu, picked, shownIds, onDone }: { menu: Menu; picked: string[]; shownIds: string[]; onDone: () => Promise<void> }) {
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  // A dish deleted meanwhile cannot be changed any more.
  const ids = picked.filter((id) => menu.dishes.some((d) => d.id === id));
  const shown = new Set(shownIds);
  const hidden = ids.filter((id) => !shown.has(id)).length;

  async function run(work: () => Promise<string>) {
    setMore(false);
    setBusy(true);
    try { toast(await work()); await onDone(); } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(false); }
  }
  const apply = (patch: object) => run(async () => `Changed ${dishCount((await api<{ count: number }>('/api/admin/menu/items/bulk', { json: { ids, patch } })).count)}`);
  async function remove() {
    setMore(false);
    if (ids.length > 500) { toast('Delete at most 500 dishes at a time.', 'danger'); return; }
    const yes = await ask({
      title: `Delete ${dishCount(ids.length)}?`, yes: `Delete ${dishCount(ids.length)}`, no: 'Keep them', danger: true,
      body: 'Past orders and invoices keep their dish names and prices. Combos with these dishes are switched off, and free gift rules for them are removed. You can bring the dishes back in History, but not the combos, free gifts and offers they were in.',
    });
    if (yes === null) return;
    await run(async () => {
      const r = await api<{ deleted: number; cascaded: Cascaded }>('/api/admin/menu/items/bulk', { method: 'DELETE', json: { ids } });
      return deletedText(`Deleted ${dishCount(r.deleted)}`, r.cascaded);
    });
  }
  const go = (path: '/r/menu/bulk-edit' | '/r/menu/addons') => { setMore(false); setPicked(ids); router.push(path); };
  const none = ids.length === 0;

  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Txt v="small" color="muted" style={{ flex: 1 }}>{none ? 'Tap the dishes to change.' : hidden > 0 ? `${ids.length} selected, ${hidden} not shown here` : `${ids.length} selected`}</Txt>
        <Button small kind="plain" title={`Select all (${shownIds.length})`} disabled={shownIds.length === 0} onPress={() => setPicked([...new Set([...ids, ...shownIds])])} style={{ minHeight: 48 }} />
        {!none && <Button small kind="plain" title="None" onPress={() => setPicked([])} style={{ minHeight: 48 }} />}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button title="Edit" icon="create-outline" disabled={none} busy={busy} onPress={() => go('/r/menu/bulk-edit')} style={{ flexGrow: 1 }} />
        <Button kind="outline" title="Sold out" disabled={none || busy} onPress={() => void apply({ isAvailable: false })} style={{ flexGrow: 1 }} />
        <Button kind="outline" title="More" icon="ellipsis-horizontal" disabled={none || busy} onPress={() => setMore(true)} />
      </View>
      <Sheet open={more} onClose={() => setMore(false)} title={dishCount(ids.length)}>
        <Row icon="checkmark-circle-outline" tone="success" title="Make available" onPress={() => void apply({ isAvailable: true })} />
        <Row icon="options-outline" tone="primary" title="Add-ons" sub="Add, change or remove a group" onPress={() => go('/r/menu/addons')} />
        <Row icon="flame-outline" title="Mark popular" onPress={() => void apply({ isPopular: true })} />
        <Row icon="flame-outline" title="Unmark popular" onPress={() => void apply({ isPopular: false })} />
        <Row icon="star-outline" title="Mark recommended" onPress={() => void apply({ isRecommended: true })} />
        <Row icon="star-outline" title="Unmark recommended" onPress={() => void apply({ isRecommended: false })} />
        <Row icon="trash-outline" tone="danger" title="Delete" sub="Asks first" onPress={() => void remove()} />
      </Sheet>
    </>
  );
}
