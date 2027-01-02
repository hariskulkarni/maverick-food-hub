import { useState } from 'react';
import { Linking, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { FormSheet, Note, Ticks, useUnsaved } from '@/components/menu/parts';
import { Head, useSteps } from '@/components/people/parts';
import { brandLook, brandText, type Brand } from '@/components/setup/brand';
import { BrandForm, type BrandText } from '@/components/setup/brand-form';
import { Badge, Button, Card, Chips, Empty, Screen, Skeleton, StatTile, Txt } from '@/components/ui';
import { API_BASE, ApiError } from '@/lib/api';
import { money } from '@/lib/format';
import { useSession } from '@/lib/session';
import { send } from '@/lib/setup';
import { changedOnly, emailProblem } from '@/lib/setup-rules';
import { radius, space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Detail { brand: Brand; restaurants: { id: string; slug: string; name: string; status: string; cuisine: string | null; branchCount: number }[] }

export default function BrandPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me } = useSession();
  const allowed = !!me?.can.includes('platform:admin');
  const load = useLoad<Detail>(allowed ? `/api/platform/brands/${id}` : null);
  const steps = useSteps(load.reload);
  const [tab, setTab] = useState('restaurants');
  const [draft, setDraft] = useState<BrandText | null>(null);
  const [uploading, setUploading] = useState(false);
  const b = load.data?.brand;
  const before = b && brandText(b);
  const change = before && draft ? changedOnly(before, draft) : {};
  const dirty = Object.keys(change).length > 0;
  useUnsaved(dirty);
  if (!allowed) return <Screen title="Brand" back><Note>Only a super admin can see this.</Note></Screen>;

  const save = async () => {
    if ((await steps.ask({ title: 'Save these changes?', body: 'Customers see them on the page of the brand at once.', yes: 'Save' })) === null) return;
    if (await steps.run('save', () => send(`/api/platform/brands/${id}`, { method: 'PATCH', json: change }))) { setDraft(null); steps.toast('Saved'); }
  };
  const off = () => void steps.guard('state', { title: `Switch off ${b!.name}?`, body: 'Its page closes for customers. Its restaurants stay open and keep their own pages.', yes: 'Switch off', danger: true }, () => send(`/api/platform/brands/${id}`, { method: 'DELETE' }));
  const on = () => void steps.guard('state', { title: `Switch on ${b!.name}?`, body: 'Customers can open its page at once.', yes: 'Switch on' }, () => send(`/api/platform/brands/${id}`, { method: 'PATCH', json: { status: 'ACTIVE' } }));
  const ok = !draft || (draft.name.trim().length >= 2 && (!draft.contactEmail.trim() || !emailProblem(draft.contactEmail)));
  return (
    <Screen title={b?.name ?? 'Brand'} sub={b ? `/brand/${b.slug}` : undefined} back load={load} footer={dirty ? <Button icon="checkmark" title="Save" busy={steps.busy === 'save' || uploading} disabled={!ok} onPress={() => void save()} /> : undefined}>
      {b && before && load.data && (
        <>
          <Badge text={brandLook(b.status).label} tone={brandLook(b.status).tone} />
          <View style={{ marginHorizontal: -space.lg }}><Chips value={tab} onChange={setTab} items={[{ id: 'restaurants', label: 'Restaurants', count: load.data.restaurants.length }, { id: 'reports', label: 'Sales' }, { id: 'text', label: 'Text and pictures' }]} /></View>
          {tab === 'restaurants' && <Members id={id} rows={load.data.restaurants} steps={steps} />}
          {tab === 'reports' && <Sales id={id} />}
          {tab === 'text' && (
            <>
              <BrandForm value={draft ?? before} onChange={(x) => setDraft((old) => ({ ...(old ?? before), ...x }))} onBusy={setUploading} />
              {b.status === 'ACTIVE' && <Button kind="outline" icon="open-outline" title="See the page as a customer" onPress={() => void Linking.openURL(`${API_BASE}/brand/${b.slug}`).catch(() => steps.toast('The phone could not open it.', 'danger'))} />}
              {b.status === 'ACTIVE' ? <Button kind="danger" icon="ban" title="Switch off the brand" busy={steps.busy === 'state'} onPress={off} /> : <Button kind="success" icon="play" title="Switch on the brand" busy={steps.busy === 'state'} onPress={on} />}
            </>
          )}
        </>
      )}
    </Screen>
  );
}

function Members({ id, rows, steps }: { id: string; rows: Detail['restaurants']; steps: ReturnType<typeof useSteps> }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const remove = async (r: Detail['restaurants'][number]) => {
    if ((await steps.ask({ title: `Take ${r.name} out of this brand?`, body: 'It stays open. It is no longer on the page of the brand, and its sales no longer count there.', yes: 'Take it out', danger: true })) === null) return;
    await steps.run(r.id, () => send(`/api/platform/brands/${id}/restaurants/${r.id}`, { method: 'DELETE' }));
  };
  return (
    <>
      {rows.length === 0 && <Empty icon="storefront-outline" title="No restaurants in this brand yet" />}
      {rows.map((r) => (
        <Card key={r.id}>
          <Txt v="strong" translate="no">{r.name}</Txt>
          <Txt v="small" color="muted">{`/r/${r.slug}, ${r.branchCount} branches`}</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button small style={{ minHeight: 48 }} kind="soft" icon="storefront-outline" title="Open" onPress={() => router.push(`/p/restaurants/${r.id}`)} />
            <Button small style={{ minHeight: 48 }} kind="plain" title="Take it out" busy={steps.busy === r.id} disabled={!!steps.busy} onPress={() => void remove(r)} />
          </View>
        </Card>
      ))}
      <Button kind="soft" icon="add" title="Add restaurants" onPress={() => setAdding(true)} />
      {adding && <AddSheet id={id} steps={steps} onClose={() => setAdding(false)} />}
    </>
  );
}

function AddSheet({ id, steps, onClose }: { id: string; steps: ReturnType<typeof useSteps>; onClose: () => void }) {
  const load = useLoad<{ restaurants: { id: string; name: string; cuisine: string | null }[] }>('/api/app/admin/setup/unassigned');
  const [picked, setPicked] = useState<string[]>([]);
  const add = async () => {
    const post = (force: boolean) => send(`/api/platform/brands/${id}/restaurants`, { json: { restaurantIds: picked, force } });
    const done = await steps.run('add', async () => {
      try { await post(false); } catch (e) {
        if (!(e instanceof ApiError) || (e.body as { error?: string } | null)?.error !== 'ALREADY_ASSIGNED') throw e;
        // Somebody else put it in a brand in the meantime.
        if ((await steps.ask({ title: 'Move them to this brand?', body: 'Some of these restaurants are already in another brand. They leave it.', yes: 'Move them', danger: true })) === null) throw new ApiError(409, 'Nothing was changed.');
        await post(true);
      }
    });
    if (done) { steps.toast('Restaurants added'); onClose(); }
  };
  const rows = load.data?.restaurants ?? [];
  return (
    <FormSheet open title="Add restaurants" save={picked.length ? `Add ${picked.length}` : 'Add'} dirty={picked.length > 0} busy={steps.busy === 'add'} canSave={picked.length > 0} error={load.data ? null : load.error?.message} onSave={() => void add()} onClose={onClose}>
      {load.loading && <Skeleton count={2} />}
      {load.data && rows.length === 0 && <Txt color="muted">Every open restaurant is in a brand already.</Txt>}
      {rows.length > 0 && <Ticks label="Open restaurants without a brand" value={picked} onChange={setPicked} options={rows.map((r) => ({ id: r.id, name: r.name, note: r.cuisine ?? undefined }))} />}
    </FormSheet>
  );
}

const LEVELS = [{ id: 'cuisine', label: 'Restaurants' }, { id: 'branch', label: 'Branches' }, { id: 'item', label: 'Dishes' }];
function Sales({ id }: { id: string }) {
  const { c } = useTheme();
  // The range starts when the chip is pressed: a path that changes each second would load for ever.
  const range = (days: number) => { const to = Date.now(); return { days, from: new Date(to - days * 86_400_000).toISOString(), to: new Date(to).toISOString() }; };
  const [r, setR] = useState(() => range(30));
  const [level, setLevel] = useState('cuisine');
  const load = useLoad<{ brand: { revenue: number; orders: number }; data: { key: string; label: string; revenue: number; orders: number }[] }>(`/api/platform/brands/${id}/reports?from=${encodeURIComponent(r.from)}&to=${encodeURIComponent(r.to)}&level=${level}`);
  const d = load.data;
  const rows = (d?.data ?? []).slice(0, 20);
  const top = Math.max(1, ...rows.map((x) => x.revenue));
  const edge = { marginHorizontal: -space.lg } as const;
  return (
    <>
      <View style={edge}><Chips value={String(r.days)} onChange={(v) => setR(range(Number(v)))} items={[7, 30, 90].map((n) => ({ id: String(n), label: `${n} days` }))} /></View>
      {load.error && !d ? <Card tone="danger"><Txt color="danger">{load.error.message}</Txt><Button small style={{ minHeight: 48 }} kind="outline" icon="refresh" title="Try again" busy={load.refreshing} onPress={load.refresh} /></Card> : null}
      {load.loading && !d && <Skeleton count={3} />}
      {d && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
            <StatTile label="Sales" value={money(d.brand.revenue)} icon="wallet" tone="primary" />
            <StatTile label="Orders" value={d.brand.orders.toLocaleString('en-IN')} icon="receipt" />
            <StatTile label="Average order" value={d.brand.orders ? money(d.brand.revenue / d.brand.orders) : '—'} icon="calculator" />
          </View>
          <View style={edge}><Chips value={level} onChange={setLevel} items={LEVELS} /></View>
          <Card>
            <Head>Most sales first</Head>
            {rows.length === 0 && <Txt color="muted">No orders in this time.</Txt>}
            {rows.map((x) => (
              <View key={x.key} accessible style={{ gap: space.xs, paddingVertical: space.xs }}>
                <View style={{ flexDirection: 'row', gap: space.md }}><Txt v="strong" translate="no" style={{ flex: 1 }}>{x.label}</Txt><Txt num>{money(x.revenue)}</Txt></View>
                <View style={{ height: 8, borderRadius: radius.pill, backgroundColor: c.sunken }}><View style={{ height: 8, borderRadius: radius.pill, backgroundColor: c.primary, width: `${Math.round((100 * x.revenue) / top)}%` }} /></View>
                <Txt v="small" color="muted">{`${x.orders} orders`}</Txt>
              </View>
            ))}
            {(d.data.length > 20) && <Txt v="small" color="muted">{`The first 20 of ${d.data.length}.`}</Txt>}
          </Card>
        </>
      )}
    </>
  );
}
