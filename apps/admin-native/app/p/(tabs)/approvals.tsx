import { useEffect, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { Ionicons } from '@expo/vector-icons';
import { useNow } from '@/components/orders';
import { confirmIdentity } from '@/components/platform/hooks';
import { DAY_MS, decisionError } from '@/components/platform/rules';
import { onQuickScroll, QUICK_SPACE } from '@/components/shell';
import { Badge, Button, Card, Chips, Empty, Screen, Txt, useFeedback } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { setBadge } from '@/lib/badges';
import { ago, dayClock } from '@/lib/format';
import { space, useTheme } from '@/lib/theme';
import { changed, useLoad } from '@/lib/use-load';

interface Request {
  id: string; action: string; status: 'PENDING' | 'APPROVED' | 'REJECTED'; summary: string; resourceType: string | null; resourceId: string | null;
  requestedBy: string; reviewedBy: string | null; reviewNote: string | null; executionError: string | null; createdAt: string; reviewedAt: string | null;
  changes: { label: string; from: string; to: string }[];
}
interface Queue { reviewer: boolean; requests: Request[] }
const LOOK = { PENDING: ['Waiting', 'warning', 'time'], APPROVED: ['Approved', 'success', 'checkmark-circle'], REJECTED: ['Rejected', 'danger', 'close-circle'] } as const;

export default function Approvals() {
  const { c } = useTheme();
  const { ask, toast } = useFeedback();
  const load = useLoad<Queue>('/api/app/admin/platform/approvals', { everyMs: 15_000, on: 'approvals' });
  const now = useNow(60_000);
  const [tab, setTab] = useState<'WAITING' | 'DONE'>('WAITING');
  const [busy, setBusy] = useState<{ id: string; what: 'approve' | 'reject' } | null>(null);
  const all = load.data?.requests ?? [];
  const reviewer = !!load.data?.reviewer;
  const waiting = all.filter((r) => r.status === 'PENDING');
  const count = load.data && waiting.length;
  useEffect(() => { if (count !== undefined) setBadge('approvals', count); }, [count]);
  const done = all.filter((r) => r.status !== 'PENDING').sort((a, b) => Date.parse(b.reviewedAt ?? b.createdAt) - Date.parse(a.reviewedAt ?? a.createdAt));

  const decide = async (r: Request, what: 'approve' | 'reject') => {
    const note = await ask(what === 'approve'
      ? { title: 'Approve this request?', body: `${r.summary}. It is carried out at once.`, yes: 'Approve', danger: true }
      : { title: 'Reject this request?', body: `${r.summary}. Nothing changes, and the person who asked sees your reason.`, yes: 'Reject', danger: true, reason: { label: 'Reason', min: 3, max: 300 } });
    if (note === null) return;
    // Every request in this queue is about a confidential right: money, access or a restaurant's business.
    const refused = what === 'approve' ? await confirmIdentity('Confirm the approval') : null;
    if (refused !== null) { if (refused) toast(refused, 'danger'); return; }
    setBusy({ id: r.id, what });
    try {
      await api(`/api/platform/approvals/${r.id}/${what}`, { method: 'POST', json: what === 'reject' ? { note } : undefined, timeoutMs: 60_000 });
      toast(what === 'approve' ? 'Approved and carried out.' : 'Request rejected.');
    } catch (e) {
      const x = e as ApiError;
      toast(decisionError((x.body as { error?: unknown } | null)?.error) ?? x.message, 'danger');
    } finally {
      changed('approvals');
      await load.reload();
      setBusy(null);
    }
  };

  return (
    <Screen title="Approvals" sub={load.data && (reviewer ? 'Requests from the team' : 'What you asked for')} load={load} scroll={false}
      top={<Chips value={tab} onChange={setTab} items={[{ id: 'WAITING', label: 'Waiting', count }, { id: 'DONE', label: 'History', count: load.data && done.length }]} />}>
      <FlashList data={tab === 'WAITING' ? waiting : done} keyExtractor={(r) => r.id} extraData={[busy, now]} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListEmptyComponent={<Empty icon="shield-checkmark-outline" title={tab === 'WAITING' ? 'Nothing is waiting' : 'No decisions yet'}
          body={reviewer ? 'A request appears here when somebody on the team asks for something only you may do.' : 'When you ask to suspend or archive a restaurant, it appears here.'} />}
        renderItem={({ item }) => <RequestCard r={item} now={now} reviewer={reviewer} busy={busy?.id === item.id ? busy.what : null} decide={decide} />} />
    </Screen>
  );
}

function RequestCard({ r, now, reviewer, busy, decide }: { r: Request; now: number; reviewer: boolean; busy: 'approve' | 'reject' | null; decide: (r: Request, what: 'approve' | 'reject') => void }) {
  const { c } = useTheme();
  const router = useRouter();
  const [label, tone, icon] = LOOK[r.status];
  const old = r.status === 'PENDING' && now - Date.parse(r.createdAt) > DAY_MS;
  return (
    <Card>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <Badge text={label} tone={tone} icon={icon} />
        {old ? <Badge text={`Waiting ${ago(r.createdAt)}`} tone="danger" icon="hourglass" /> : <Txt v="small" color="muted">{ago(r.createdAt)}</Txt>}
      </View>
      <Txt v="heading">{r.summary}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}><Txt v="small" color="muted">Asked by</Txt><Txt v="small" translate="no">{r.requestedBy}</Txt><Txt v="small" color="muted">{dayClock(r.createdAt)}</Txt></View>
      {r.changes.map((x) => (
        <View key={x.label} accessible accessibilityLabel={`${x.label}: now ${x.from}, then ${x.to}`} style={{ gap: 2, paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: c.border }}>
          <Txt v="small" color="muted">{x.label}</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
            <Txt>{x.from}</Txt><Ionicons name="arrow-forward" size={16} color={c.muted} /><Txt v="strong">{x.to}</Txt>
          </View>
        </View>
      ))}
      {r.executionError ? <><Txt v="small" color="danger">The last try failed:</Txt><Txt v="small">{r.executionError}</Txt></> : null}
      {r.reviewedBy ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}><Txt v="small" color="muted">{r.status === 'APPROVED' ? 'Approved by' : 'Rejected by'}</Txt><Txt v="small" translate="no">{r.reviewedBy}</Txt>{r.reviewedAt ? <Txt v="small" color="muted">{dayClock(r.reviewedAt)}</Txt> : null}</View> : null}
      {r.reviewNote ? <Txt translate="no">{`“${r.reviewNote}”`}</Txt> : null}
      {r.resourceType === 'Restaurant' && r.resourceId ? <Button small style={{ minHeight: 48 }} kind="soft" icon="storefront" title="Open the restaurant" onPress={() => router.push(`/p/restaurants/${r.resourceId}`)} /> : null}
      {reviewer && r.status === 'PENDING' && (
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button style={{ flex: 1 }} kind="outline" icon="close" title="Reject" busy={busy === 'reject'} disabled={!!busy} onPress={() => decide(r, 'reject')} />
          <Button style={{ flex: 1 }} kind="success" icon="finger-print" title="Approve" busy={busy === 'approve'} disabled={!!busy} onPress={() => decide(r, 'approve')} />
        </View>
      )}
    </Card>
  );
}
