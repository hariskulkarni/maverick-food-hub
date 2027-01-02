import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Badge, Button, Card, Empty, Screen, Txt, useFeedback } from '@/components/ui';
import { CallButton, Fact, saidBy } from '@/components/riders/parts';
import { api } from '@/lib/api';
import { ROSTER, type Roster } from '@/lib/map-data';
import { useLoad } from '@/lib/use-load';

export default function MyRider() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const load = useLoad<Roster>(ROSTER, { everyMs: 30_000 });
  const r = load.data?.riders.find((x) => x.id === id);

  const remove = async () => {
    if (!r) return;
    const yes = await ask({ title: `Remove ${r.name ?? r.phone ?? 'this rider'}?`, body: 'The rider no longer rides only for you and goes back to all Flavrly orders. You can ask them again later by phone number.', yes: 'Remove rider', danger: true });
    if (yes === null) return;
    setBusy(true);
    try {
      await api(`/api/admin/dedicated-riders/${r.id}`, { method: 'DELETE' });
      toast('The rider is back with the Flavrly riders.');
      void load.reload();
      router.back();
    } catch (e) { toast(saidBy(e), 'danger'); }
    setBusy(false);
  };

  return (
    <Screen back title="Rider" load={load} footer={r?.phone ? <CallButton phone={r.phone} kind="primary" /> : undefined}>
      {load.data && !r && <Empty icon="bicycle-outline" title="This rider is no longer yours" />}
      {r && (
        <>
          <Txt v="display" translate="no">{r.name ?? 'Rider'}</Txt>
          <Badge tone={r.isOnline ? 'success' : 'neutral'} icon={r.isOnline ? 'radio-button-on' : 'moon'} text={r.isOnline ? 'On duty' : 'Off duty'} />
          <Card>
            {r.phone && <Fact label="Phone" raw>{r.phone}</Fact>}
            {r.restaurantName && load.data?.isGroup && <Fact label="Restaurant" raw>{r.restaurantName}</Fact>}
            <Fact label="Deliveries">{String(r.totalDeliveries)}</Fact>
            {r.totalDeliveries > 0 && <Fact label="Rating">{r.rating.toFixed(1)}</Fact>}
            {r.vehicleNumber || r.vehicleType ? <Fact label="Vehicle" raw>{[r.vehicleType, r.vehicleNumber].filter(Boolean).join(' ')}</Fact> : null}
          </Card>
          <Button kind="outline" icon="map-outline" title="Show on the map" onPress={() => router.navigate(`/r/riders?rider=${r.id}&t=${Date.now()}` as never)} />
          {r.own ? <Button kind="outline" icon="person-remove-outline" title="Remove this rider" busy={busy} onPress={() => void remove()} /> : <Txt color="muted">This rider belongs to another restaurant of your group. Switch to that restaurant to remove them.</Txt>}
        </>
      )}
    </Screen>
  );
}
