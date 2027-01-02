import { useState } from 'react';
import { Note, useUnsaved } from '@/components/menu/parts';
import { restaurantLook, type RestaurantState } from '@/components/platform/rules';
import { DragList } from '@/components/setup/drag-list';
import { Button, Empty, Screen, Txt, useFeedback } from '@/components/ui';
import { moved } from '@/lib/menu-rules';
import { useSession } from '@/lib/session';
import { said, send } from '@/lib/setup';
import { useLoad } from '@/lib/use-load';

interface Item extends RestaurantState { id: string; name: string }

export default function RestaurantOrder() {
  const { me } = useSession();
  const { ask, toast } = useFeedback();
  const load = useLoad<{ restaurants: Item[] }>('/api/app/admin/platform/restaurants');
  /** The new order, until it is saved. */
  const [ids, setIds] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  useUnsaved(!!ids);
  const all = load.data?.restaurants ?? [];
  const byId = new Map(all.map((r) => [r.id, r]));
  // A restaurant added since then goes to the end.
  const list = ids ? [...ids.flatMap((id) => byId.get(id) ?? []), ...all.filter((r) => !ids.includes(r.id))] : all;
  if (!me?.can.includes('restaurants:write')) return <Screen title="Order of restaurants" back><Note>Only a super admin can change this.</Note></Screen>;
  const save = async () => {
    if ((await ask({ title: 'Save this order?', body: 'Customers see the restaurants in this order at once.', yes: 'Save the order' })) === null) return;
    setBusy(true);
    try { await send('/api/platform/restaurants/reorder', { json: { ids: list.map((r) => r.id) } }); await load.reload(); setIds(null); toast('Order saved'); } catch (e) { toast(said(e), 'danger'); } finally { setBusy(false); }
  };
  return (
    <Screen title="Order of restaurants" back load={load} footer={ids ? <Button icon="checkmark" title="Save the order" busy={busy} onPress={() => void save()} /> : undefined}>
      <Txt color="muted">Customers see restaurants in this order. Hold the handle and drag, or tap it to choose a place.</Txt>
      {load.data && all.length === 0 ? <Empty icon="storefront-outline" title="No restaurants yet" />
        : <DragList disabled={busy} items={list.map((r) => ({ id: r.id, title: r.name, sub: restaurantLook(r).label }))} onMove={(a, b) => setIds(moved(list, a, b).map((r) => r.id))} />}
    </Screen>
  );
}
