import { useRouter } from 'expo-router';
import { useRun } from '@/components/fleet/parts';
import { NumberCard } from '@/components/fleet/settings';
import { Card, Row, Screen, Toggle, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/use-load';

type Key = 'routeDeviation' | 'etaBreach' | 'longWaitAtRestaurant' | 'signalLoss';
type Settings = Record<Key, { enabled: boolean; minutes: number; metres?: number }>;
const PATH = '/api/platform/safety-alerts/settings';
const ALERTS: { key: Key; title: string; what: string; minutes: string; max: number }[] = [
  { key: 'routeDeviation', title: 'Away from the way', what: 'A rider with an order stays far from the way between the restaurant and the customer.', minutes: 'For at least (minutes)', max: 60 },
  { key: 'etaBreach', title: 'Late order', what: 'An order is later than the promised time.', minutes: 'Later than promised by (minutes)', max: 120 },
  { key: 'longWaitAtRestaurant', title: 'Long wait at the restaurant', what: 'The rider is at the restaurant and the food is ready, but it is not picked up.', minutes: 'Waiting for (minutes)', max: 120 },
  { key: 'signalLoss', title: 'No signal for long', what: 'No position from a rider who has an order. Call the rider then.', minutes: 'No position for (minutes)', max: 120 },
];

export default function SafetyAlerts() {
  const router = useRouter();
  const { ask } = useFeedback();
  const { busy, run } = useRun();
  const load = useLoad<Settings>(PATH);
  const save = (key: Key, patch: object) => run(key, async () => { const now = await api<Settings>(PATH, { method: 'PATCH', json: { [key]: patch } }); load.mutate(() => now); return 'Saved'; });
  const turn = async (key: Key, title: string, on: boolean) => {
    if (!on && (await ask({ title: `Turn off: ${title}?`, body: 'Nobody is told about this any more, until you turn it on again.', yes: 'Turn off', danger: true })) === null) return;
    await save(key, { enabled: on });
  };
  return (
    <Screen back title="Safety alerts" load={load}>
      <Txt color="muted">When the live map warns about a rider with an order. Each alert can be turned off.</Txt>
      {load.data && ALERTS.map(({ key, title, what, minutes, max }) => {
        const v = load.data![key];
        return (
          <Card key={key}>
            <Toggle title={title} value={v.enabled} disabled={!!busy} onChange={(on) => void turn(key, title, on)} />
            <Txt v="small" color="muted">{what}</Txt>
            <NumberCard plain key={`${v.minutes}/${v.metres}`} busy={busy === key} disabled={!v.enabled || !!busy} onSave={(x) => void save(key, x)}
              fields={[{ key: 'minutes', label: minutes, value: v.minutes, min: 1, max, whole: true }, ...(v.metres === undefined ? [] : [{ key: 'metres', label: 'Away by (metres)', value: v.metres, min: 50, max: 5000, whole: true }])]} />
          </Card>
        );
      })}
      <Card>
        <Row icon="map" title="Live map" onPress={() => router.push('/p/live' as never)} />
        <Row icon="shield" title="SOS alerts" onPress={() => router.push('/p/riders/sos' as never)} />
      </Card>
    </Screen>
  );
}
