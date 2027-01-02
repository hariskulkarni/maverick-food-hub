import { useRef, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { Pick } from '@/components/menu/parts';
import { CopyRow, openPage, Retry } from '@/components/money/parts';
import { Fact, saidBy } from '@/components/riders/parts';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { Badge, Button, Card, Chips, Empty, Screen, Sheet, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { day, dayClock } from '@/lib/format';
import { attentionItems, deadline, look, mustGoBack, NOTHING, rupees, statusChoices, TABS, words, type Attention, type MoneyRow, type Tab } from '@/lib/money';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Page { rows: MoneyRow[]; nextCursor: string | null }

export default function Payments() {
  const { c } = useTheme();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('payments');
  const [status, setStatus] = useState('');
  const path = `/api/admin/razorpay/${tab}?status=${status}`;
  const load = useLoad<Page>(path, { everyMs: 30_000, on: 'money' });
  const attention = useLoad<Attention>('/api/admin/razorpay/attention', { everyMs: 30_000, on: 'money' });
  /** Everything read before the newest page, so a refresh of the first page leaves no gap. */
  const [older, setOlder] = useState<{ path: string; rows: MoneyRow[]; cursor: string | null }>({ path: '', rows: [], cursor: null });
  const [more, setMore] = useState<{ path: string; busy: boolean; error?: string } | null>(null);
  const [open, setOpen] = useState<MoneyRow | null>(null);
  const showing = useRef(path);

  const kept = older.path === path ? older : null;
  const first = load.data?.rows ?? [];
  const fresh = new Set(first.map((r) => r.id));
  const rows = [...first, ...(kept?.rows ?? []).filter((r) => !fresh.has(r.id))];
  const cursor = kept ? kept.cursor : load.data?.nextCursor ?? null;
  const reading = more?.path === path ? more : null;

  const show = (t: Tab, s = '') => { setTab(t); setStatus(s); setOlder({ path: '', rows: [], cursor: null }); setMore(null); showing.current = `/api/admin/razorpay/${t}?status=${s}`; };
  async function readMore() {
    if (!cursor || reading?.busy) return;
    setMore({ path, busy: true });
    try {
      const page = await api<Page>(`${path}&cursor=${encodeURIComponent(cursor)}`);
      if (showing.current !== path) return;
      const known = new Set(rows.map((r) => r.id));
      setOlder({ path, rows: [...rows, ...page.rows.filter((r) => !known.has(r.id))], cursor: page.nextCursor });
      setMore(null);
    } catch (e) { if (showing.current === path) setMore({ path, busy: false, error: saidBy(e) }); }
  }
  const refresh = () => { setOlder({ path: '', rows: [], cursor: null }); void attention.reload(); void load.refresh(); };
  useQuickActions([
    { icon: 'settings-outline', label: 'Razorpay setup', onPress: () => router.push('/r/money/setup') },
    { icon: 'business-outline', label: 'Flavrly PG payments', onPress: () => router.push('/r/money/pg') },
  ]);

  const items = attention.data ? attentionItems(attention.data) : null;
  return (
    <Screen title="Payments" sub="Paid through Razorpay" back load={{ ...load, refresh }} scroll={false}
      top={<Chips value={tab} onChange={(t) => show(t)} items={TABS} />}>
      <FlashList data={rows} keyExtractor={(r) => r.id} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={
          <View style={{ gap: space.md, paddingBottom: space.md }}>
            {attention.error && !attention.data && <Card><Retry text="We could not check what needs attention." onPress={() => void attention.reload()} /></Card>}
            {items?.length === 0 && <Badge tone="success" icon="checkmark-circle" text="Nothing needs your attention right now." />}
            {items?.map((i) => (
              <Card key={i.title} tone="danger">
                <Txt v="heading">{`${i.title}: ${i.n}`}</Txt>
                <Txt>{i.detail}</Txt>
                {i.go && <Button kind="outline" title="Show them" onPress={() => show(...i.go!)} />}
              </Card>
            ))}
            <Pick label="Status" value={status} options={statusChoices(tab)} onChange={(s) => show(tab, s)} />
            {tab === 'disputes' && (
              <Card>
                <Txt v="small" color="muted">Answer disputes in Razorpay, signed in to the account that received the money. A missed deadline usually means the money goes back to the customer.</Txt>
                <Button kind="outline" icon="open-outline" title="Open Razorpay disputes" onPress={() => openPage('https://dashboard.razorpay.com/app/disputes')} />
              </Card>
            )}
          </View>
        }
        ListEmptyComponent={<Empty icon="card-outline" title={status ? 'Nothing matches this status' : 'Nothing here yet'} body={status ? undefined : NOTHING[tab]} />}
        ListFooterComponent={cursor ? (
          <View style={{ paddingTop: space.md }}>
            {reading?.error ? <Retry text={`The list may be incomplete. ${reading.error}`} onPress={() => void readMore()} /> : <Button kind="outline" title="Load more" busy={!!reading?.busy} onPress={() => void readMore()} />}
          </View>
        ) : null}
        renderItem={({ item: r }) => <RowCard tab={tab} r={r} onPress={() => setOpen(r)} />} />
      <Sheet open={!!open} onClose={() => setOpen(null)} title={open?.orderCode ? `Order ${open.orderCode}` : TABS.find((t) => t.id === tab)!.label}>
        {open && <Detail tab={tab} r={open} onOrder={(id) => { setOpen(null); router.push(`/r/orders/${id}`); }} />}
      </Sheet>
    </Screen>
  );
}

const dated = (tab: Tab, r: MoneyRow) => (tab === 'disputes' ? '' : r.createdAt ? dayClock(r.createdAt) : '');

function RowCard({ tab, r, onPress }: { tab: Tab; r: MoneyRow; onPress: () => void }) {
  const [label, tone] = look(tab, r);
  const due = tab === 'disputes' && r.status.toLowerCase() === 'open' ? deadline(r.respondBy) : null;
  return (
    <Card onPress={onPress} tone={mustGoBack(r) || due?.urgent ? 'danger' : undefined} label={`${r.orderCode ?? ''} ${rupees(r.amountPaise)}, ${label}`}>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        {tab === 'settlements' ? <Txt v="heading" style={{ flex: 1 }}>{r.createdAt ? day(r.createdAt) : '—'}</Txt>
          : r.orderCode ? <Txt v="heading" translate="no" style={{ flex: 1 }}>{r.orderCode}</Txt> : <Txt color="muted" style={{ flex: 1 }}>No order linked</Txt>}
        <Txt v="heading" num>{rupees(r.amountPaise)}</Txt>
      </View>
      <Badge text={label} tone={tone} />
      {r.extra && <Txt v="small">{mustGoBack(r) ? 'Extra payment: must go back to the customer' : 'Extra payment, sent back'}</Txt>}
      {due && <Txt v="small" color={due.urgent ? 'danger' : 'muted'}>{due.left ? `${due.text} (${due.left})` : due.text}</Txt>}
      {tab !== 'settlements' && dated(tab, r) ? <Txt v="small" color="muted">{dated(tab, r)}</Txt> : null}
    </Card>
  );
}

function Detail({ tab, r, onOrder }: { tab: Tab; r: MoneyRow; onOrder: (id: string) => void }) {
  const [label, tone] = look(tab, r);
  const ids: [string, string | null | undefined][] = [
    ['Payment ID', r.gatewayPaymentId], ['Refund ID', r.gatewayRefundId], ['Dispute ID', tab === 'disputes' ? r.id : null], ['Bank reference', r.settlementUtr ?? r.arn ?? r.utr],
  ];
  return (
    <>
      <Badge text={label} tone={tone} />
      <Fact label="Amount">{rupees(r.amountPaise)}</Fact>
      {!!r.refundedPaise && <Fact label="Refunded">{rupees(r.refundedPaise)}</Fact>}
      {tab === 'payments' && <Fact label="Razorpay fee">{rupees(r.feePaise)}</Fact>}
      {tab === 'settlements' && <><Fact label="Fees">{rupees(r.feesPaise)}</Fact><Fact label="Tax">{rupees(r.taxPaise)}</Fact></>}
      {tab === 'disputes' && (
        <>
          <Fact label="Answer by">{r.status.toLowerCase() === 'open' ? deadline(r.respondBy).text : '—'}</Fact>
          {r.phase && <Fact label="Stage">{words(r.phase)}</Fact>}
          {r.reasonCode && <Fact label="Reason">{words(r.reasonCode)}</Fact>}
        </>
      )}
      {dated(tab, r) ? <Fact label="Date">{dated(tab, r)}</Fact> : null}
      {r.error ? <Txt color="danger">{r.error}</Txt> : null}
      {ids.map(([name, value]) => (value ? <CopyRow key={name} label={name} value={value} /> : null))}
      {r.orderId && <Button icon="receipt-outline" title="Open the order" onPress={() => onOrder(r.orderId!)} />}
    </>
  );
}
