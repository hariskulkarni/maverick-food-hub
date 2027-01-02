import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Badge, Button, Empty, Field, Row, Screen, Sheet, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { ROSTER, useSos, type Roster } from '@/lib/map-data';
import { useLoad } from '@/lib/use-load';
import { saidBy } from '@/components/riders/parts';
import { MODES } from '@/components/riders/modes';

export default function MyRiders() {
  const router = useRouter();
  const { toast } = useFeedback();
  const load = useLoad<Roster>(ROSTER, { everyMs: 30_000 });
  const { active } = useSos('r');
  const [adding, setAdding] = useState(false);
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const d = load.data;

  const add = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ asked: { name: string | null }; riderTold: boolean }>('/api/admin/dedicated-riders', { json: { phone: phone.trim() } });
      setAdding(false);
      setPhone('');
      if (r.riderTold) toast('We asked the rider. They join your list after they say yes.');
      else toast('The message to the rider could not be sent. Please call the rider.', 'danger');
      void load.reload();
    } catch (e) { setError(saidBy(e)); }
    setBusy(false);
  };

  return (
    <Screen back title="My riders" load={load} footer={<Button icon="person-add" title="Add a rider" onPress={() => setAdding(true)} />}>
      {d && (
        <>
          <Row icon="git-branch-outline" tone="info" title="How orders find a rider" sub={MODES.find((m) => m.id === d.dispatch.riderDispatchMode)?.title} onPress={() => router.push('/r/riders/dispatch' as never)} />
          <Row icon="shield-outline" tone={active.length ? 'danger' : 'neutral'} title="Rider safety" sub={active.length ? 'A rider needs help now' : 'SOS and open reports'} onPress={() => router.push('/r/riders/sos' as never)} />
          {d.asked.length > 0 && <Txt v="heading" accessibilityRole="header">Waiting for a yes</Txt>}
          {d.asked.map((a) => <Row key={a.id} raw icon="hourglass-outline" tone="warning" title={a.name ?? 'Rider'} right={<Badge tone="warning" text="Asked" />} />)}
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
        <Txt color="muted">Enter the phone number of an approved rider. We ask the rider first. They ride only for you after they say yes.</Txt>
        <Field label="Phone number of the rider" value={phone} onChangeText={(t) => { setPhone(t); setError(''); }} error={error} keyboardType="phone-pad" autoComplete="off" autoFocus />
        <Button title="Ask this rider" icon="send" busy={busy} disabled={phone.replace(/\D/g, '').length < 10} onPress={() => void add()} />
      </Sheet>
    </Screen>
  );
}
