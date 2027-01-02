import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Badge, Card, Empty, Screen, Txt } from '@/components/ui';
import { CallButton } from '@/components/riders/parts';
import { SosCard } from '@/components/riders/sos';
import { ago } from '@/lib/format';
import { useSos } from '@/lib/map-data';
import { space } from '@/lib/theme';

const words = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');

export default function RestaurantSos() {
  const router = useRouter();
  const { load, alerts, active, incidents } = useSos('r');
  const closed = alerts.filter((a) => a.status !== 'ACTIVE');
  return (
    <Screen back title="Rider safety" sub="Your own riders" load={load}>
      {active.map((a) => <SosCard key={a.id} alert={a} scope="r" onDone={load.reload} onMap={() => router.navigate(`/r/riders?rider=${a.riderId}&t=${Date.now()}` as never)} />)}
      {!active.length && !closed.length && !incidents.length && <Empty icon="shield-checkmark-outline" title="No alerts" body="An SOS of your riders and their open reports appear here." />}
      {incidents.length > 0 && <Txt v="heading" accessibilityRole="header">Open reports</Txt>}
      {incidents.map((i) => (
        <Card key={i.id}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}><Badge tone="warning" text={words(i.type)} /><Badge text={words(i.status)} /></View>
          <Txt v="strong" translate="no">{i.rider.name ?? 'Rider'}</Txt>
          <Txt translate="no">{i.description}</Txt>
          <Txt v="small" color="muted">{ago(i.createdAt)}</Txt>
          <CallButton phone={i.rider.phone} />
        </Card>
      ))}
      {closed.length > 0 && <Txt v="heading" accessibilityRole="header">Closed in the last 24 hours</Txt>}
      {closed.map((a) => <SosCard key={a.id} alert={a} scope="r" onDone={load.reload} />)}
    </Screen>
  );
}
