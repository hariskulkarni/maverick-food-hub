import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { FleetMap } from '@/components/fleet/map';
import { Badges, Tiles, useRun } from '@/components/fleet/parts';
import { useQuickActions } from '@/components/shell';
import { Badge, Button, Card, Empty, Screen, StatTile, Toggle, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { confirmOwner } from '@/lib/app-lock';
import { dayClock } from '@/lib/format';
import { useSession } from '@/lib/session';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

export interface SurgeZone { id: string; name: string; label: string; centerLat: number; centerLng: number; radiusKm: number; multiplier: number; isActive: boolean; activeFrom: string | null; activeTo: string | null }
const windowText = (z: SurgeZone) => z.activeFrom && z.activeTo ? `From ${dayClock(z.activeFrom)} to ${dayClock(z.activeTo)}` : z.activeFrom ? `Starts on ${dayClock(z.activeFrom)}` : z.activeTo ? `Ends on ${dayClock(z.activeTo)}` : 'At all times';

export default function Surge() {
  const router = useRouter();
  const { me } = useSession();
  const { ask, toast } = useFeedback();
  const { busy, run } = useRun();
  const load = useLoad<{ zones: SurgeZone[] }>('/api/platform/surge-zones', { everyMs: 60_000 });
  /** One zone fills the map after a press. */
  const [near, setNear] = useState<string | null>(null);
  const zones = load.data?.zones ?? [];
  const on = zones.filter((z) => z.isActive);
  const canWrite = !!me?.can.includes('ops:write');
  const add = () => router.push('/p/fleet/surge/edit' as never);
  useQuickActions(canWrite ? [{ icon: 'add', label: 'New busy area', onPress: add }] : null);

  const sure = async (title: string) => {
    const no = await confirmOwner(title);
    if (no) toast(no, 'danger');
    return no === null;
  };
  const turn = async (z: SurgeZone) => {
    const yes = await ask(z.isActive
      ? { title: 'Turn off this busy area?', body: `${z.name}: riders stop seeing it at once.`, yes: 'Turn off' }
      : { title: 'Turn on this busy area?', body: `${z.name}: riders see it with ${z.multiplier}× pay.`, yes: 'Turn on' });
    if (yes === null || !(await sure('Change a busy area'))) return;
    await run(z.id, async () => { await api(`/api/platform/surge-zones/${z.id}`, { method: 'PATCH', json: { isActive: !z.isActive } }); return z.isActive ? 'Turned off' : 'Turned on'; });
    void load.reload();
  };
  const remove = async (z: SurgeZone) => {
    if ((await ask({ title: 'Delete this busy area?', body: `${z.name}: riders stop seeing it at once. This cannot be undone.`, yes: 'Delete', danger: true })) === null || !(await sure('Delete a busy area'))) return;
    await run(z.id, async () => { await api(`/api/platform/surge-zones/${z.id}`, { method: 'DELETE' }); return 'Deleted'; });
    void load.reload();
  };

  const shown = zones.filter((z) => !near || z.id === near);
  return (
    <Screen back title="Busy areas" load={load}
      top={zones.length ? <View style={{ height: 220 }}><FleetMap circles={(shown.length ? shown : zones).map((z) => ({ id: z.id, name: z.name, lat: z.centerLat, lng: z.centerLng, radiusKm: z.radiusKm, on: z.isActive }))} /></View> : undefined}>
      <Txt color="muted">Areas with more orders than riders. Riders see them on their map, with the higher pay.</Txt>
      <Tiles>
        <StatTile label="Areas" value={String(zones.length)} icon="map" />
        <StatTile label="On" value={String(on.length)} icon="flame" tone="warning" />
        <StatTile label="Highest" value={on.length ? `${Math.max(...on.map((z) => z.multiplier))}×` : '—'} icon="trending-up" />
      </Tiles>
      {near && <Button kind="soft" icon="map" title="Show all areas on the map" onPress={() => setNear(null)} />}
      {!zones.length && <Empty icon="map-outline" title="No busy areas yet" body="Mark an area on the map to bring riders there." action={canWrite ? <Button icon="add" title="New busy area" onPress={add} /> : undefined} />}
      {zones.map((z) => (
        <Card key={z.id}>
          <Txt v="heading" translate="no">{z.name}</Txt>
          <Txt v="small" color="muted" translate="no">{z.label}</Txt>
          <Badges>
            <Badge text={`${z.multiplier}× pay`} tone="success" icon="trending-up" />
            <Badge text={`${z.radiusKm} km around`} />
            {!z.isActive && <Badge text="Off" icon="pause" />}
          </Badges>
          <Txt v="small" color="muted">{windowText(z)}</Txt>
          <Button kind="soft" icon="locate" title="Show on the map" onPress={() => setNear(z.id)} />
          {canWrite && (
            <>
              <Toggle title={z.isActive ? 'On' : 'Off'} value={z.isActive} disabled={!!busy} onChange={() => void turn(z)} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                <Button kind="outline" icon="create-outline" title="Edit" disabled={!!busy} onPress={() => router.push(`/p/fleet/surge/edit?id=${z.id}` as never)} style={{ flexGrow: 1 }} />
                <Button kind="danger" icon="trash-outline" title="Delete" busy={busy === z.id} disabled={!!busy} onPress={() => void remove(z)} style={{ flexGrow: 1 }} />
              </View>
            </>
          )}
        </Card>
      ))}
    </Screen>
  );
}
