import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { File } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import { Button, Card, Screen, Txt, useFeedback } from '@/components/ui';
import { Note, Tick } from '@/components/menu/parts';
import { AreaMap } from '@/components/settings/area-map';
import { useSave } from '@/components/settings/form';
import { shapeOf, zonesPath } from '@/components/settings/zones';
import { api } from '@/lib/api';
import { saidBy } from '@/lib/menu';
import { plural } from '@/lib/menu-rules';
import { ringAreaKm2, type LngLat, type ZoneRow } from '@/lib/settings-rules';
import { useBranch } from '@/lib/settings';
import { useLoad } from '@/lib/use-load';

type FileZone = Pick<ZoneRow, 'name' | 'type' | 'centerLat' | 'centerLng' | 'radiusKm'> & { polygon: LngLat[] | null };
interface Read { zones: FileZone[]; problems: string[] }
const km2 = (z: FileZone) => (z.polygon ? ringAreaKm2(z.polygon) : Math.PI * (z.radiusKm ?? 0) ** 2);

export default function ZonesImport() {
  const { branch: branchId } = useLocalSearchParams<{ branch: string }>();
  const { load: settings, branch } = useBranch(branchId);
  const load = useLoad<{ zones: ZoneRow[] }>(zonesPath(branchId));
  const { toast } = useFeedback();
  const [read, setRead] = useState<Read | null>(null);
  const [name, setName] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [reading, setReading] = useState(false);
  const { busy, save } = useSave(false);
  const have = load.data?.zones ?? [];
  const picked = read?.zones.filter((z) => chosen.includes(z.name)) ?? [];
  const pin = branch?.latitude != null && branch.longitude != null ? { lat: branch.latitude, lng: branch.longitude } : null;

  async function choose() {
    const r = await DocumentPicker.getDocumentAsync({ type: '*/*' });
    const a = r.canceled ? undefined : r.assets[0];
    if (!a) return;
    if ((a.size ?? 0) > 1_000_000) { toast('This file is larger than 1 MB. Export only the zones.', 'danger'); return; }
    setReading(true);
    try {
      const next = await api<Read>('/api/app/admin/settings/zone-file', { json: { text: await new File(a.uri).text() } });
      setRead(next);
      setName(a.name);
      // A name that is there already is probably the same zone again.
      setChosen(next.zones.map((z) => z.name).filter((n) => !have.some((h) => h.name === n)));
    } catch (e) { setRead(null); toast(saidBy(e), 'danger'); } finally { setReading(false); }
  }
  async function go() {
    const done: string[] = [];
    const ok = await save(async () => {
      for (const z of picked) {
        // Switched off: the first zone that is on replaces the simple delivery charge of the branch.
        await api('/api/admin/delivery-zones', { json: { ...z, branchId, isActive: false } });
        done.push(z.name);
      }
    }, picked.length === 1 ? '1 zone added, switched off' : `${picked.length} zones added, switched off`);
    // What is left can be tried again without adding anything twice.
    if (!ok && done.length) { setRead((r) => r && { ...r, zones: r.zones.filter((z) => !done.includes(z.name)) }); void load.reload(); }
  }

  return (
    <Screen title="Load areas from a file" back load={settings.data ? load : settings}
      footer={read?.zones.length ? <Button title={`Add ${plural(picked.length, 'zone', 'zones')}`} busy={busy} disabled={!picked.length} onPress={() => void go()} /> : undefined}>
      <Card>
        <Txt>A GeoJSON or KML file, up to 1 MB. In Google My Maps, export the map as KML, not KMZ.</Txt>
        <Txt v="small" color="muted">Nothing is saved until you press Add.</Txt>
        {name ? <Txt v="strong" translate="no">{name}</Txt> : null}
        <Button kind={read ? 'outline' : 'primary'} icon="document-outline" title={read ? 'Choose another file' : 'Choose a file'} busy={reading} onPress={() => void choose()} />
      </Card>
      {read && read.problems.length > 0 && <Note>{`Left out: ${read.problems.join(' ')}`}</Note>}
      {read && read.zones.length > 0 && (
        <>
          <AreaMap key={name} height={300} pin={pin} shapes={[...have.flatMap((z) => shapeOf(z, 'off')), ...picked.flatMap((z) => shapeOf(z, 'mine'))]} />
          <Card>
            <Txt v="heading">Zones in the file</Txt>
            {read.zones.map((z) => <Tick key={z.name} raw title={z.name} sub={`${km2(z).toFixed(2)} km²${have.some((h) => h.name === z.name) ? '. You already have a zone with this name' : ''}`} on={chosen.includes(z.name)} onPress={() => setChosen(chosen.includes(z.name) ? chosen.filter((n) => n !== z.name) : [...chosen, z.name])} />)}
          </Card>
          <Note tone="info">New zones start switched off, with the delivery charge of the branch. Open each one, check the charge, then switch it on.</Note>
        </>
      )}
    </Screen>
  );
}
