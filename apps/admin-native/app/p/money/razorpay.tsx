/** Payments, refunds, disputes and settlements of Razorpay, for every restaurant. */
import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Line, MoneyList, Pick, useAct } from '@/components/platform-money';
import { useKept } from '@/components/platform/hooks';
import { Badge, Button, Card, Chips, Empty, Row, Screen, Txt, useFeedback } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { dayClock } from '@/lib/format';
import { attentionItems, deadline, paise, recheckMessage, RZP_EMPTY, RZP_FILTERS, RZP_STATUS, rzpAction, rzpLook, type RzpAttention, type RzpRow, type RzpTab } from '@/lib/money-rules';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Page { rows: RzpRow[]; nextCursor: string | null }
const TABS: { id: RzpTab; label: string }[] = [{ id: 'payments', label: 'Payments' }, { id: 'refunds', label: 'Refunds' }, { id: 'disputes', label: 'Disputes' }, { id: 'settlements', label: 'Settlements' }];

export default function Razorpay() {
  const router = useRouter();
  const p = useLocalSearchParams<{ tab?: RzpTab; status?: string }>();
  const [tab, setTab] = useState<RzpTab>(p.tab && p.tab in RZP_STATUS ? p.tab : 'payments');
  const [status, setStatus] = useState(p.status ?? '');
  const [restaurantId, setRestaurantId] = useState('');
  const names = useLoad<{ restaurants: { id: string; name: string }[] }>('/api/app/admin/money/restaurants');
  const attention = useLoad<RzpAttention>('/api/platform/razorpay/attention', { everyMs: 30_000, on: 'money' });
  const path = `/api/platform/razorpay/${tab}?${new URLSearchParams({ ...(status ? { status } : {}), ...(restaurantId ? { restaurantId } : {}) })}`;
  /** What was shown when older pages were asked for, and those pages; only for that list. A newer first page goes on top of it. */
  const [more, setMore] = useState<{ path: string; rows: RzpRow[]; next: string | null } | null>(null);
  const load = useLoad<Page>(path, { everyMs: 30_000, on: 'money' });
  const kept = useKept({ ...load, refresh: () => { setMore(null); return load.refresh(); } });
  const [loadingMore, setLoadingMore] = useState(false);
  const { toast } = useFeedback();
  const { act, busy, notice } = useAct(async () => { setMore(null); await Promise.all([load.reload(), attention.reload()]); });

  const d = load.data;
  const older = more?.path === path ? more : null;
  const first = d?.rows ?? [];
  const rows = [...first, ...(older?.rows ?? []).filter((r) => !first.some((f) => f.id === r.id))];
  const next = older ? older.next : d?.nextCursor ?? null;
  const show = (t: RzpTab, s: string) => { setTab(t); setStatus(s); };

  const loadMore = async () => {
    if (!d || !next) return;
    setLoadingMore(true);
    try {
      const page = await api<Page>(`${path}&cursor=${encodeURIComponent(next)}`);
      setMore({ path, rows: [...rows, ...page.rows], next: page.nextCursor });
    } catch (e) { toast((e as ApiError).message, 'danger'); } finally { setLoadingMore(false); }
  };
  const recheck = async (r: RzpRow) => {
    const a = await act<{ state?: string; status?: string }>({ id: r.id, path: `/api/platform/razorpay/${tab}/${encodeURIComponent(r.id)}/recheck` });
    if (a) toast(recheckMessage(a.state ?? a.status ?? ''), 'info');
  };
  const retry = async (r: RzpRow) => {
    const a = await act<{ status: string }>({
      id: r.id, path: `/api/platform/razorpay/refunds/${encodeURIComponent(r.id)}/retry`,
      ask: { title: `Send ${paise(r.amountPaise)} back again?`, body: `To the customer of order ${r.orderCode ?? '—'}, ${r.restaurantName}. We first check with Razorpay that it was not already paid back.`, yes: `Refund ${paise(r.amountPaise)}`, danger: true },
    });
    if (!a) return;
    if (a.status === 'FAILED') toast('Razorpay refused the refund again. The reason is in the list.', 'danger');
    else { toast(a.status === 'COMPLETED' ? 'The refund was made.' : 'Refund sent. Waiting for Razorpay to confirm it.'); setStatus(''); }
  };

  const items = attention.data ? attentionItems(attention.data) : [];
  const header = (
    <>
      {notice}
      {items.length > 0 && <Card tone="warning"><Txt v="heading" accessibilityRole="header">Needs attention</Txt>{items.map((i) => <Row key={i.title} title={`${i.title}: ${i.n}`} sub={i.detail} onPress={i.go ? () => show(...i.go!) : undefined} />)}</Card>}
      {attention.error && <Card tone="danger"><Txt>{attention.error.message}</Txt></Card>}
      <Pick label="Restaurant" all="All restaurants" value={restaurantId} onChange={setRestaurantId} items={names.data?.restaurants ?? []} />
      {tab === 'disputes' && <Txt color="muted">Disputes are answered in the Razorpay Dashboard.</Txt>}
    </>
  );
  return (
    <Screen title="Razorpay" back load={kept} scroll={false}
      top={<>
        <Chips value={tab} onChange={(t) => show(t, '')} items={TABS} />
        <Chips<string> value={status} onChange={setStatus} items={[{ id: '', label: 'All' }, ...Object.entries(RZP_STATUS[tab]).map(([id, [label]]) => ({ id, label })), ...Object.entries(RZP_FILTERS[tab]).map(([id, label]) => ({ id, label }))]} />
      </>}>
      <MoneyList rows={rows} load={load} header={header} empty={load.loading ? <Txt color="muted">Loading…</Txt> : <Empty icon="card-outline" title={status || restaurantId ? 'Nothing matches this filter.' : 'Nothing here yet'} body={status || restaurantId ? undefined : RZP_EMPTY[tab]} />}
        footer={next ? <Button kind="outline" title="Load more" busy={loadingMore} onPress={() => void loadMore()} /> : null}>
        {(r) => {
          const [label, tone] = rzpLook(tab, r);
          const action = rzpAction(tab, r);
          const due = tab === 'disputes' && r.status.toLowerCase() === 'open' ? deadline(r.respondBy) : null;
          const back = (r.refundedPaise ?? 0) >= r.amountPaise;
          return (
            <Card>
              <Line label={tab === 'settlements' ? r.restaurantName : r.orderCode ?? 'No order linked'} value={paise(r.amountPaise)} strong raw={tab === 'settlements' || !!r.orderCode} />
              {tab !== 'settlements' && <Txt v="small" color="muted" translate="no">{r.restaurantName}</Txt>}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                <Badge text={label} tone={tone} />
                {r.extra && <Badge text={back ? 'Extra payment, sent back' : 'Extra payment: must go back'} tone={back ? 'neutral' : 'danger'} />}
              </View>
              {due && <Txt color={due.urgent ? 'danger' : 'text'}>{`Answer by: ${due.text}`}</Txt>}
              {r.error ? <Txt v="small" translate="no">{r.error}</Txt> : null}
              {(r.refundedPaise ?? 0) > 0 && <Line label="Refunded" value={paise(r.refundedPaise)} />}
              {r.feePaise != null && <Line label="Razorpay fee" value={paise(r.feePaise)} />}
              {r.feesPaise != null && <Line label="Fees" value={paise(r.feesPaise)} />}
              {r.taxPaise != null && <Line label="Tax" value={paise(r.taxPaise)} />}
              {r.phase ? <Line label="Stage" value={r.phase.replace(/_/g, ' ')} raw /> : null}
              {r.reasonCode ? <Line label="Reason" value={r.reasonCode.replace(/_/g, ' ')} raw /> : null}
              {r.gatewayPaymentId || r.gatewayRefundId || tab === 'disputes' ? <Line label="Razorpay ID" value={r.gatewayPaymentId ?? r.gatewayRefundId ?? r.id} raw /> : null}
              {r.settlementUtr || r.arn || r.utr ? <Line label="Bank reference" value={(r.settlementUtr ?? r.arn ?? r.utr)!} raw /> : null}
              {r.createdAt && <Txt v="small" color="muted">{dayClock(r.createdAt)}</Txt>}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {r.orderId && <Button small kind="outline" title="Open order" onPress={() => router.push(`/p/orders/${r.orderId}`)} />}
                {action && <Button small kind={action === 'retry' ? 'danger' : 'soft'} icon="refresh" title={action === 'retry' ? 'Send again' : 'Recheck'} busy={busy === r.id} disabled={!!busy} onPress={() => void (action === 'retry' ? retry(r) : recheck(r))} />}
              </View>
            </Card>
          );
        }}
      </MoneyList>
    </Screen>
  );
}
