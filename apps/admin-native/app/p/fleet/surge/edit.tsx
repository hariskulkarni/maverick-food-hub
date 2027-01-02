import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { FleetMap } from '@/components/fleet/map';
import { NUMBERS, useRun, WhenField } from '@/components/fleet/parts';
import { useUnsaved } from '@/components/menu/parts';
import { PlaceSearch } from '@/components/riders/place-search';
import { Button, Empty, Field, Screen, Toggle, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { confirmOwner } from '@/lib/app-lock';
import { numberProblem, whenIso, whenOf } from '@/lib/fleet';
import type { LatLng } from '@/lib/map-core';
import { useLoad } from '@/lib/use-load';
import type { SurgeZone } from './index';

export default function EditSurge() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const load = useLoad<{ zones: SurgeZone[] }>(id ? '/api/platform/surge-zones' : null);
  const row = load.data?.zones.find((z) => z.id === id);
  if (!id) return <Form />;
  if (row) return <Form row={row} />;
  return <Screen back title="Busy area" load={load}><Empty icon="map-outline" title="This busy area no longer exists" /></Screen>;
}

function Form({ row }: { row?: SurgeZone }) {
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const { busy, run } = useRun();
  const [searching, setSearching] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [first] = useState(() => ({
    name: row?.name ?? '', label: row?.label ?? 'Busy area', center: (row ? { lat: row.centerLat, lng: row.centerLng } : null) as LatLng | null, radius: String(row?.radiusKm ?? 2), multiplier: String(row?.multiplier ?? 1.5),
    from: whenOf(row?.activeFrom), to: whenOf(row?.activeTo), isActive: row?.isActive ?? true,
  }));
  const [f, setF] = useState(first);
  const set = (change: Partial<typeof f>) => setF((x) => ({ ...x, ...change }));
  const dirty = JSON.stringify(f) !== JSON.stringify(first);
  const leave = useUnsaved(dirty && !busy);
  const wrong = { radius: numberProblem(f.radius, 0.1, 50), multiplier: numberProblem(f.multiplier, 1, 5) };
  const activeFrom = whenIso(f.from), activeTo = whenIso(f.to);
  const order = activeFrom && activeTo && activeTo <= activeFrom ? 'The end must be after the start.' : null;
  const ready = f.name.trim().length >= 2 && !!f.center && !wrong.radius && !wrong.multiplier && activeFrom !== undefined && activeTo !== undefined && !order;

  const save = async () => {
    if (!f.center) return;
    const multiplier = Number(f.multiplier), radiusKm = Number(f.radius);
    if (f.isActive && (await ask({ title: 'Save this busy area?', body: `Riders see ${multiplier}× pay within ${radiusKm} km of this place.`, yes: 'Save' })) === null) return;
    const no = await confirmOwner('Change a busy area');
    if (no !== null) { if (no) toast(no, 'danger'); return; }
    const json = { name: f.name.trim(), label: f.label.trim() || 'Busy area', centerLat: f.center.lat, centerLng: f.center.lng, radiusKm, multiplier, isActive: f.isActive, activeFrom, activeTo };
    const ok = await run('save', async () => { await api(row ? `/api/platform/surge-zones/${row.id}` : '/api/platform/surge-zones', { method: row ? 'PATCH' : 'POST', json }); return 'Saved'; });
    if (ok) leave(() => router.back());
  };

  return (
    <Screen back title={row ? 'Edit busy area' : 'New busy area'} footer={<Button title="Save" busy={!!busy} disabled={!ready || !dirty} onPress={() => void save()} />}
      top={
        <View style={{ height: 240 }}>
          <FleetMap circles={f.center ? [{ id: 'new', name: f.name, ...f.center, radiusKm: wrong.radius ? 0.1 : Number(f.radius), on: f.isActive }] : undefined} onPress={(center) => { set({ center }); setNote(null); }} />
        </View>}>
      <Txt color={f.center ? 'muted' : 'text'}>{f.center ? 'Press the map to move the middle of the area.' : 'Press the map where the middle of the area is, or search for the place.'}</Txt>
      {f.center && <Txt v="small" color="muted" num selectable translate="no">{`${f.center.lat.toFixed(5)}, ${f.center.lng.toFixed(5)}`}</Txt>}
      <Button kind="soft" icon="search" title="Search for the place" onPress={() => setSearching(true)} />
      {note ? <Txt v="small" color="warning">{note}</Txt> : null}
      <Field label="Name" value={f.name} onChangeText={(name) => set({ name })} maxLength={120} hint="At least 2 letters." />
      <Field label="What riders read" value={f.label} onChangeText={(label) => set({ label })} maxLength={60} />
      <Field label="Radius (km)" value={f.radius} onChangeText={(radius) => set({ radius })} error={wrong.radius} {...NUMBERS} />
      <Field label="Times the pay (1 to 5)" value={f.multiplier} onChangeText={(multiplier) => set({ multiplier })} error={wrong.multiplier} {...NUMBERS} />
      <WhenField label="From" hint="Empty: at once." value={f.from} onChange={(from) => set({ from })} />
      <WhenField label="Until" hint="Empty: until you turn it off." value={f.to} onChange={(to) => set({ to })} />
      {order && <Txt color="danger" accessibilityLiveRegion="polite">{order}</Txt>}
      <Toggle title="On" sub="Riders see this area." value={f.isActive} onChange={(isActive) => set({ isActive })} />
      {searching && <PlaceSearch near={() => f.center} onClose={() => setSearching(false)} onPick={(p) => { set({ center: { lat: p.lat, lng: p.lng } }); setNote(p.note); setSearching(false); }} />}
    </Screen>
  );
}
