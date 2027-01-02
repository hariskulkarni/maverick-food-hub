import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Line, MoneyList, useAct, useSuperAdmin } from '@/components/platform-money';
import { Badge, Button, Card, Chips, Empty, Screen, SearchField, Txt, useFeedback } from '@/components/ui';
import { dayClock } from '@/lib/format';
import { PAYOUT, rupees, type FailedTrip, type RiderPayouts } from '@/lib/money-rules';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

const SHOW = [['ALL', 'All'], ['LATE', 'Late'], ['REQUESTED', 'Requested'], ['PAID', 'Paid'], ['FAILED', 'Failed'], ['TRIPS', 'Failed trips']] as const;

export default function Payouts() {
  const router = useRouter();
  const p = useLocalSearchParams<{ show?: string }>();
  const [show, setShow] = useState(p.show ?? 'ALL');
  const [q, setQ] = useState('');
  const load = useLoad<RiderPayouts>('/api/app/admin/money/rider-payouts', { everyMs: 30_000, on: 'money' });
  const { act, busy, notice } = useAct(load.reload);
  const { toast } = useFeedback();
  const mayAct = useSuperAdmin();
  const d = load.data;
  const text = q.trim().toLowerCase();
  const rows = (d?.rows ?? []).filter((r) => (show === 'ALL' || (show === 'LATE' ? r.late : r.status === show)) && `${r.rider.name ?? ''} ${r.rider.phone ?? ''} ${r.upiId ?? ''} ${r.reference ?? ''}`.toLowerCase().includes(text));
  const trips = (d?.trips ?? []).filter((t) => `${t.rider} ${t.code}`.toLowerCase().includes(text));
  const count = (id: string) => id === 'TRIPS' ? d?.trips.length : id === 'ALL' ? undefined : d?.rows.filter((r) => (id === 'LATE' ? r.late : r.status === id)).length;

  async function decide(t: FailedTrip, pay: boolean) {
    const amount = rupees(t.amount);
    const r = await act<{ riderTold?: boolean }>({
      id: `${t.id}${pay}`, path: `/api/platform/failed-trips/${t.id}`, method: 'PATCH',
      ask: pay ? { title: `Pay ${amount}?`, body: `${t.rider} gets ${amount} for trip ${t.code}. This cannot be undone.`, yes: `Pay ${amount}` }
        : { title: 'Pay nothing for this trip?', body: `It is recorded as the fault of ${t.rider}, who does not get ${amount}. This cannot be undone.`, yes: 'Do not pay', danger: true, reason: { label: 'Reason', min: 3, max: 300 } },
      json: (reason: string) => (pay ? { pay } : { pay, reason }), done: pay ? "Added to the rider's earnings." : 'Recorded. The rider is not paid.',
    });
    if (r?.riderTold === false) toast('The message to the rider could not be sent. Please call the rider.', 'info');
  }

  const top = (
    <>
      <View style={{ paddingHorizontal: space.lg }}><SearchField value={q} onChangeText={setQ} placeholder="Rider, phone, UPI ID or UTR" /></View>
      <Chips<string> value={show} onChange={setShow} items={SHOW.map(([id, label]) => ({ id, label, count: count(id) }))} />
    </>
  );
  return (
    <Screen title="Rider withdrawals" back load={load} scroll={false} top={top}>
      {d && show === 'TRIPS' && (
        <MoneyList rows={trips} load={load} empty={<Empty title="No failed trips to decide" />}
          header={<>{notice}<Txt color="muted">{"The rider had the food, but the delivery failed. If it was not the rider's fault, pay the full amount. The rider gets a message either way."}</Txt></>}>
          {(t) => (
            <Card>
              <Line label={t.rider} value={rupees(t.amount)} strong raw />
              <Txt v="small" color="muted" translate="no">{t.code}</Txt>
              {t.why ? <Txt>{t.why}</Txt> : null}
              {mayAct && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  <Button title="Pay full amount" kind="success" icon="checkmark" busy={busy === `${t.id}true`} disabled={!!busy} onPress={() => void decide(t, true)} style={{ flexGrow: 1 }} />
                  <Button title="Rider's fault" kind="outline" busy={busy === `${t.id}false`} disabled={!!busy} onPress={() => void decide(t, false)} style={{ flexGrow: 1 }} />
                </View>
              )}
            </Card>
          )}
        </MoneyList>
      )}
      {d && show !== 'TRIPS' && (
        <MoneyList rows={rows} load={load} empty={<Empty icon="wallet-outline" title="No withdrawals here" />}
          header={<Card>
            <Line label="Waiting to be paid" value={`${rupees(d.kpi.requested)} (${d.kpi.requestedCount})`} strong />
            <Line label="Paid so far" value={rupees(d.kpi.paid)} />
            <Line label="Failed" value={String(d.kpi.failed)} />
          </Card>}>
          {(r) => (
            <Card onPress={() => router.push(`/p/money/rider-payouts/${r.id}`)} label={`${r.rider.name ?? r.rider.phone ?? ''}, ${rupees(r.amount)}, ${PAYOUT[r.status]?.[0] ?? r.status}`}>
              <Line label={r.rider.name ?? r.rider.phone ?? '—'} value={rupees(r.amount)} strong raw />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                <Badge text={PAYOUT[r.status]?.[0] ?? r.status} tone={PAYOUT[r.status]?.[1]} />
                {r.late && <Badge text="Late" tone="danger" icon="alarm" />}
              </View>
              <Txt v="small" color="muted">{`Asked ${dayClock(r.requestedAt)}`}</Txt>
            </Card>
          )}
        </MoneyList>
      )}
    </Screen>
  );
}
