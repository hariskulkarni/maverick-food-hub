/** What needs a person now: rider SOS and the alerts of live operations. Home shows the first of them, /p/orders/attention all. */
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Badge, Button, Card, Txt, useFeedback } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { ago } from '@/lib/format';
import { useSession } from '@/lib/session';
import { space } from '@/lib/theme';
import { changed, useLoad } from '@/lib/use-load';
import { alertLabel, isSuspended, SEVERITY, sortAlerts, type Alert } from './rules';

export interface Sos { id: string; riderId: string; name: string | null; phone: string | null; note: string | null; triggeredAt: string }
export interface LiveOps {
  counts: {
    critical: number; high: number; medium: number; low: number; resolvedToday: number; onlineRiders: number; totalRiders: number; pausedBranches: number;
    pendingPayment: number; codPendingCount: number; codPendingSum: number; paymentFailedToday: number;
  };
  alerts: Alert[]; sos: Sos[];
}
const call = (phone: string) => void Linking.openURL(`tel:${phone}`).catch(() => {});
const wrap = { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' } as const;
const big = { minHeight: 48 } as const;

/** The website refreshes the same list every 30 seconds. */
export function useLiveOps() {
  const { me } = useSession();
  const load = useLoad<LiveOps>(me?.can.includes('ops:read') ? '/api/app/admin/platform/live-ops' : null, { everyMs: 15_000, on: ['orders', 'riders'] });
  const { toast } = useFeedback();
  const [busy, setBusy] = useState<string | null>(null);
  const act = async (a: Alert, kind: 'acknowledge' | 'resolve') => {
    setBusy(a.id);
    try {
      await api(`/api/platform/escalations/${a.id}/${kind}`, { method: 'POST' });
      load.mutate((d) => ({ ...d, alerts: kind === 'resolve' ? d.alerts.filter((x) => x.id !== a.id) : d.alerts.map((x) => (x.id === a.id ? { ...x, status: 'ACKNOWLEDGED' } : x)) }));
      toast(kind === 'resolve' ? 'Alert resolved' : 'You have taken this alert');
      changed('orders');
      await load.reload();
    } catch (e) { toast((e as ApiError).message, 'danger'); } finally { setBusy(null); }
  };
  const [scanning, setScanning] = useState(false);
  const scan = async () => {
    setScanning(true);
    try { await api('/api/platform/escalations/scan', { method: 'POST', timeoutMs: 60_000 }); changed('orders'); await load.reload(); toast('All orders checked'); }
    catch (e) { toast((e as ApiError).message, 'danger'); } finally { setScanning(false); }
  };
  return { load, busy, act, scan, scanning, alerts: sortAlerts(load.data?.alerts ?? []), canAct: !!me?.can.includes('ops:write') };
}

export function SosCard({ sos }: { sos: Sos }) {
  const router = useRouter();
  return (
    <Card tone="danger">
      <View style={wrap}><Badge text="SOS" tone="danger" icon="warning" /><Txt v="small" color="danger">{ago(sos.triggeredAt)}</Txt></View>
      {sos.name ? <Txt v="heading" translate="no">{sos.name}</Txt> : <Txt v="heading">Rider</Txt>}
      {sos.note ? <Txt translate="no">{sos.note}</Txt> : null}
      <View style={wrap}>
        {sos.phone ? <Button kind="danger" icon="call" title="Call the rider" onPress={() => call(sos.phone!)} /> : null}
        <Button kind="outline" icon="map" title="See on the map" onPress={() => router.navigate('/p/live')} />
      </View>
    </Card>
  );
}

export function AlertCard({ alert: a, busy, canAct, act }: { alert: Alert; busy: boolean; canAct: boolean; act: (a: Alert, kind: 'acknowledge' | 'resolve') => void }) {
  const router = useRouter();
  const s = SEVERITY[a.severity];
  const rider = a.order.assignment?.rider;
  return (
    <Card>
      <View style={wrap}>
        <Badge text={s.label} tone={s.tone} icon="alert-circle" />
        {a.status === 'ACKNOWLEDGED' && <Badge text="Taken" icon="checkmark" />}
        {isSuspended(a) && <Badge text="Rider suspended" tone="danger" icon="ban" />}
        <Txt v="small" color="muted">{ago(a.createdAt)}</Txt>
      </View>
      <Txt v="heading">{alertLabel(a)}</Txt>
      <Txt>{a.message}</Txt>
      <Txt v="small" color="muted" translate="no">{[a.order.branch.restaurant.name, rider?.user?.name].filter(Boolean).join(' · ')}</Txt>
      <View style={wrap}>
        <Button small style={big} kind="soft" icon="receipt" title="Open order" onPress={() => router.push(`/p/orders/${a.orderId}`)} />
        {rider?.user?.phone ? <Button small style={big} kind="outline" icon="bicycle" title="Call the rider" onPress={() => call(rider.user!.phone!)} /> : null}
        {a.order.customer.phone ? <Button small style={big} kind="outline" icon="call" title="Call the customer" onPress={() => call(a.order.customer.phone!)} /> : null}
      </View>
      {canAct && (
        <View style={wrap}>
          {a.status === 'OPEN' && <Button small style={big} kind="outline" icon="hand-left" title="I take this" busy={busy} onPress={() => act(a, 'acknowledge')} />}
          <Button small style={big} kind="success" icon="checkmark-done" title="Resolved" busy={busy} onPress={() => act(a, 'resolve')} />
        </View>
      )}
    </Card>
  );
}
