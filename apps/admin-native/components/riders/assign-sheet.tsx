/** Choose a rider for an order: a restaurant gives a waiting order to a rider; a super admin moves an order to another rider. */
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button, Empty, Sheet, Tap, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { kmText } from '@/lib/map-core';
import { radius, space, useTheme } from '@/lib/theme';
import { changed, useLoad } from '@/lib/use-load';
import { saidBy } from './parts';

interface Candidate { riderId: string; riderName: string | null; distanceKm: number | null; currentLoad: number }
interface Given { status?: string }
export interface AssignJob { orderId: string; code: string; move: boolean; /** Who has it now. */ fromRider?: string }

export function AssignSheet({ job, onClose, onDone }: { job: AssignJob; onClose: () => void; onDone: () => void }) {
  const { c } = useTheme();
  const { toast } = useFeedback();
  const load = useLoad<Candidate[]>(job.move ? `/api/app/admin/riders/platform/candidates?orderId=${job.orderId}` : `/api/admin/orders/${job.orderId}/suggest-riders`, { everyMs: 15_000, on: 'riders' });
  const [pick, setPick] = useState<Candidate | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const list = load.data?.filter((r) => r.riderId !== job.fromRider);

  const send = async (auto: boolean) => {
    setBusy(auto ? 'auto' : 'pick');
    setError('');
    try {
      const url = `/api/admin/orders/${job.orderId}`;
      const a = auto ? await api<Given>(`${url}/auto-assign`, { method: 'POST' })
        : await api<Given>(`${url}/${job.move ? 'reassign' : 'assign'}`, { json: { riderId: pick!.riderId, ...(job.move ? { reason: 'Ops reassign from live map' } : {}) } });
      onClose();
      toast(a.status === 'PENDING' ? 'The rider was asked and has to accept.' : 'The rider has the order.');
      changed('orders', 'riders');
      onDone();
    } catch (e) {
      setError(saidBy(e));
      setBusy('');
      void load.reload();
    }
  };

  return (
    <Sheet open onClose={onClose} busy={!!busy} title={job.move ? `Give ${job.code} to another rider` : `Choose a rider for ${job.code}`}>
      {job.move && <Txt color="muted">The order leaves the rider who has it now.</Txt>}
      {load.loading && <ActivityIndicator color={c.primary} accessibilityLabel="Loading" />}
      {load.error && !list && <Empty icon="alert-circle-outline" title="The riders did not load" body={load.error.message} action={<Button title="Try again" icon="refresh" onPress={load.refresh} busy={load.refreshing} />} />}
      {list?.length === 0 && <Empty icon="bicycle-outline" title="No rider can take this now" body="Riders appear here when they are on duty and may take this order." action={<Button kind="outline" title="Look again" icon="refresh" onPress={load.refresh} busy={load.refreshing} />} />}
      {list?.map((r) => {
        const on = pick?.riderId === r.riderId;
        return (
          <Tap key={r.riderId} feel="select" accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setPick(r)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60, padding: space.md, borderRadius: radius.md, borderWidth: on ? 2 : 1, borderColor: on ? c.primary : c.border, backgroundColor: on ? c.primarySoft : c.card }}>
            <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={22} color={on ? c.primary : c.muted} />
            <View style={{ flex: 1 }}>
              <Txt v="strong" translate="no">{r.riderName ?? 'Rider'}</Txt>
              <Txt v="small" color="muted">{r.currentLoad ? r.currentLoad === 1 ? 'Has 1 order' : `Has ${r.currentLoad} orders` : 'No order'}</Txt>
            </View>
            {r.distanceKm != null && Number.isFinite(r.distanceKm) ? <Txt v="strong" num>{kmText(r.distanceKm)}</Txt> : null}
          </Tap>
        );
      })}
      {error ? <Txt color="danger" accessibilityLiveRegion="assertive">{error}</Txt> : null}
      {!!list?.length && <Button title={pick ? `Give to ${pick.riderName ?? 'this rider'}` : 'Choose a rider above'} icon="checkmark" disabled={!pick || !!busy} busy={busy === 'pick'} onPress={() => void send(false)} />}
      {!job.move && !!list?.length && <Button kind="outline" icon="flash" title="Ask the best rider" disabled={!!busy} busy={busy === 'auto'} onPress={() => void send(true)} />}
    </Sheet>
  );
}
