import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { Badges, useRun, useTableFile } from '@/components/fleet/parts';
import type { KycDoc } from '@/components/fleet/kyc';
import { ChoiceSheet, Note, Tick } from '@/components/menu/parts';
import { useDebounced, useKept } from '@/components/platform/hooks';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { Badge, Button, Card, Chips, Empty, Row, Screen, SearchField, Sheet, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { confirmOwner } from '@/lib/app-lock';
import { isExpired, KYC_STATUS, KYC_TYPE, maskNumber, todayIst } from '@/lib/fleet';
import { day, dayClock } from '@/lib/format';
import { space, useTheme } from '@/lib/theme';
import { changed, useLoad } from '@/lib/use-load';

interface Queue { documents: KycDoc[]; counts: Record<string, number> }
const LIMIT = 100;

export default function Documents() {
  const { c } = useTheme();
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const { busy, run } = useRun();
  const files = useTableFile();
  const [status, setStatus] = useState('PENDING');
  const [type, setType] = useState('');
  const [text, setText] = useState('');
  const [oldest, setOldest] = useState(true);
  const [sheet, setSheet] = useState<'type' | 'more' | null>(null);
  /** Null: not choosing several. */
  const [chosen, setChosen] = useState<string[] | null>(null);
  const search = useDebounced(text).trim();
  const filters = new URLSearchParams({ take: String(LIMIT), ...(status && { status }), ...(type && { type }), ...(search && { search }) }).toString();
  const load = useKept(useLoad<Queue>(`/api/platform/kyc?${filters}`, { everyMs: 15_000, on: ['approvals', 'riders'] }));
  const rows = [...(load.data?.documents ?? [])].sort((a, b) => a.submittedAt.localeCompare(b.submittedAt) * (oldest ? 1 : -1));
  const n = load.data?.counts ?? {};
  const pending = rows.filter((d) => d.status === 'PENDING').map((d) => d.id);
  const picked = (chosen ?? []).filter((id) => pending.includes(id));

  useQuickActions(chosen ? null : [
    { icon: 'checkmark-done', label: 'Choose several', onPress: () => { setStatus('PENDING'); setChosen([]); } },
    { icon: 'funnel', label: 'Kind of document', onPress: () => setSheet('type') },
    { icon: 'swap-vertical', label: oldest ? 'Newest first' : 'Oldest first', onPress: () => setOldest(!oldest) },
    { icon: 'download', label: 'Download the list', onPress: () => setSheet('more') },
  ]);

  const approve = async () => {
    const no = await confirmOwner('Approve rider documents');
    if (no !== null) { if (no) toast(no, 'danger'); return; }
    if ((await ask({ title: `Approve ${picked.length} documents?`, body: 'Only if you have looked at each picture. A rider with all documents approved can go on duty.', yes: 'Approve' })) === null) return;
    let ok = 0;
    await run('many', async () => {
      for (const id of picked) { try { await api(`/api/platform/kyc/${id}`, { method: 'PATCH', json: { action: 'approve' } }); ok++; } catch { /* counted below */ } }
      if (ok < picked.length) throw new Error(`Approved ${ok} of ${picked.length}. Open the others one by one: a date of birth may be missing.`);
      return `Approved ${ok} of ${picked.length}`;
    });
    setChosen(null);
    changed('approvals', 'riders');
    void load.reload();
  };

  return (
    <Screen back title="Rider documents" sub={chosen ? `${picked.length} chosen` : undefined} load={load} scroll={false}
      footer={chosen ? (
        <>
          <Button icon="checkmark-done" title={`Approve ${picked.length}`} busy={busy === 'many'} disabled={!picked.length} onPress={() => void approve()} />
          <Button kind="plain" title="Cancel" disabled={!!busy} onPress={() => setChosen(null)} />
        </>
      ) : undefined}
      top={<>
        <View style={{ paddingHorizontal: space.lg }}><SearchField value={text} onChangeText={setText} placeholder="Name, phone, vehicle or last 4 digits" /></View>
        <Chips<string> value={status} onChange={(s) => { setStatus(s); setChosen(null); }} items={[{ id: 'PENDING', label: 'Pending', count: n.PENDING }, { id: 'APPROVED', label: 'Approved' }, { id: 'REJECTED', label: 'Rejected' }, { id: 'EXPIRED', label: 'Expired', count: n.EXPIRED }, { id: '', label: 'All' }]} />
      </>}>
      <FlashList data={rows} extraData={chosen} keyExtractor={(d) => d.id} onScroll={onQuickScroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={
          <View style={{ gap: space.sm, paddingBottom: space.md }}>
            <Badges>
              <Badge tone="warning" icon="alert-circle" text={`${n.EXPIRING_30D ?? 0} expire in 30 days`} />
              <Badge tone="success" text={`${n.APPROVED ?? 0} approved in 30 days`} />
              <Badge tone="danger" text={`${n.REJECTED ?? 0} rejected in 30 days`} />
              {type ? <Badge text={KYC_TYPE[type]} icon="funnel" /> : null}
            </Badges>
            {rows.length === LIMIT && <Note tone="neutral">{`Only ${LIMIT} documents show. Search or choose a kind to find the others.`}</Note>}
          </View>}
        ListEmptyComponent={<Empty icon="document-text-outline" title="No documents here" body="Try another state or a shorter search." />}
        renderItem={({ item: d }) => {
          const s = KYC_STATUS[d.status] ?? { text: d.status, tone: 'neutral' as const };
          const name = d.rider.user.name ?? d.rider.user.phone ?? 'Rider';
          if (chosen) {
            const on = chosen.includes(d.id);
            return <Card><Tick raw title={name} sub={KYC_TYPE[d.type]} on={on} disabled={d.status !== 'PENDING' || !!busy} onPress={() => setChosen(on ? chosen.filter((x) => x !== d.id) : [...chosen, d.id])} /></Card>;
          }
          return (
            <Card onPress={() => router.push(`/p/fleet/kyc/${d.id}` as never)} label={`${name}, ${KYC_TYPE[d.type]}, ${s.text}`}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
                <Txt v="heading" translate="no" style={{ flexShrink: 1 }}>{name}</Txt>
                <Badge text={s.text} tone={s.tone} />
              </View>
              <Txt>{KYC_TYPE[d.type] ?? d.type}</Txt>
              <Txt v="small" color="muted" num translate="no">{maskNumber(d.type, d.numberLast4)}</Txt>
              <Txt v="small" color="muted">{`Sent on ${dayClock(d.submittedAt)}`}</Txt>
              {d.expiresOn ? <Txt v="small" color={isExpired(d.expiresOn) ? 'danger' : 'muted'}>{isExpired(d.expiresOn) ? `Expired on ${day(d.expiresOn)}` : `Valid until ${day(d.expiresOn)}`}</Txt> : null}
            </Card>
          );
        }} />
      <ChoiceSheet open={sheet === 'type'} title="Kind of document" value={type} options={[{ id: '', label: 'All kinds' }, ...Object.entries(KYC_TYPE).map(([id, label]) => ({ id, label }))]} onClose={() => setSheet(null)} onChange={(v) => { setType(v); setSheet(null); }} />
      <Sheet open={sheet === 'more'} onClose={() => setSheet(null)} title="Download the list">
        <Txt color="muted">The list as it is filtered now. Document numbers stay hidden except the last 4 digits.</Txt>
        {(['xlsx', 'csv'] as const).map((f) => <Row key={f} icon="document-outline" title={f === 'xlsx' ? 'Excel file' : 'CSV file'} onPress={() => { setSheet(null); void files.get(`/api/app/admin/fleet/kyc-export?${filters}&format=${f}`, `flavrly-kyc-${todayIst()}.${f}`); }} />)}
      </Sheet>
      {files.sheet}
    </Screen>
  );
}
