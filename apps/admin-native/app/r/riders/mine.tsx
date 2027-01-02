import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Badge, Button, Card, Empty, Field, Row, Screen, Sheet, Txt, useFeedback } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { day } from '@/lib/format';
import { ROSTER, useSos, type Asked, type Roster } from '@/lib/map-data';
import { useLoad } from '@/lib/use-load';
import { saidBy } from '@/components/riders/parts';
import { MODES } from '@/components/riders/modes';

/** With this setting a restaurant's own riders get none of its orders. */
const FleetOnly = ({ onChange }: { onChange: () => void }) => (
  <Card tone="warning">
    <Txt>Your orders go to Flavrly riders only, so your own riders get none of them.</Txt>
    <Button kind="outline" icon="git-branch-outline" title="Change how orders find a rider" onPress={onChange} />
  </Card>
);

export default function MyRiders() {
  const router = useRouter();
  const { toast } = useFeedback();
  const load = useLoad<Roster>(ROSTER, { everyMs: 30_000, on: 'riders' });
  const { active } = useSos('r');
  const [adding, setAdding] = useState(false);
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const d = load.data;
  const fleetOnly = d?.dispatch.riderDispatchMode === 'FLEET_ONLY';
  const toDispatch = () => { setAdding(false); router.push('/r/riders/dispatch' as never); };

  const add = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ asked: Asked; /** Only about a rider of this restaurant. */ riderTold?: boolean }>('/api/admin/dedicated-riders', { json: { phone: phone.trim() } });
      setAdding(false);
      setPhone('');
      if (r.riderTold === false) toast('The message to the rider could not be sent. Please call the rider.', 'danger');
      else toast('If this number belongs to an approved Flavrly rider, they have been asked.');
      void load.reload();
    } catch (e) { setError(e instanceof ApiError && e.status === 429 ? 'You can ask 20 numbers a day. Try again tomorrow.' : saidBy(e)); }
    setBusy(false);
  };

  return (
    <Screen back title="My riders" load={load} footer={<Button icon="person-add" title="Add a rider" onPress={() => setAdding(true)} />}>
      {d && (
        <>
          <Row icon="git-branch-outline" tone="info" title="How orders find a rider" sub={MODES.find((m) => m.id === d.dispatch.riderDispatchMode)?.title} onPress={toDispatch} />
          {fleetOnly && (d.riders.length > 0 || d.asked.length > 0) && <FleetOnly onChange={toDispatch} />}
          <Row icon="shield-outline" tone={active.length ? 'danger' : 'neutral'} title="Rider safety" sub={active.length ? 'A rider needs help now' : 'SOS and open reports'} onPress={() => router.push('/r/riders/sos' as never)} />
          {d.asked.length > 0 && <Txt v="heading" accessibilityRole="header">Numbers you asked in the last 7 days</Txt>}
          {d.asked.map((a) => <Row key={a.ending} icon="call-outline" title={`Number ending in ${a.ending}`} sub={`Asked on ${day(a.at)}`} />)}
          {d.asked.length > 0 && <Txt v="small" color="muted">A rider who says yes appears in your list. For privacy we do not show whether a number belongs to a rider, or a no.</Txt>}
          <Txt v="heading" accessibilityRole="header">{`Your riders (${d.riders.length})`}</Txt>
          {d.isGroup && <Txt color="muted">Riders are shared across your whole group.</Txt>}
          {d.riders.map((r) => (
            <Row key={r.id} raw icon="bicycle" tone={r.isOnline ? 'success' : 'neutral'} title={r.name ?? r.phone ?? 'Rider'} sub={(d.isGroup ? r.restaurantName : r.vehicleNumber) ?? undefined}
              right={<Badge tone={r.isOnline ? 'success' : 'neutral'} icon={r.isOnline ? 'radio-button-on' : 'moon'} text={r.isOnline ? 'On duty' : 'Off duty'} />} onPress={() => router.push(`/r/riders/${r.id}` as never)} />
          ))}
          {!d.riders.length && <Empty icon="bicycle-outline" title="No riders of your own yet" body="Add a rider by phone number. Until then your orders use the Flavrly riders." />}
        </>
      )}
      <Sheet open={adding} onClose={() => setAdding(false)} title="Add a rider" busy={busy}>
        <Txt color="muted">Enter the phone number of an approved Flavrly rider. We ask the rider first. They ride only for you after they say yes at flavrly.in/rider. If they say no, you can ask them again after 7 days.</Txt>
        {fleetOnly && <FleetOnly onChange={toDispatch} />}
        <Field label="Phone number of the rider" value={phone} onChangeText={(t) => { setPhone(t); setError(''); }} error={error} keyboardType="phone-pad" autoComplete="off" autoFocus />
        <Button title="Ask this rider" icon="send" busy={busy} disabled={phone.replace(/\D/g, '').length < 10} onPress={() => void add()} />
      </Sheet>
    </Screen>
  );
}
