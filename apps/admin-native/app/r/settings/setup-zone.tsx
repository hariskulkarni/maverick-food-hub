import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Card, Empty, Field, IconButton, Screen, Txt } from '@/components/ui';
import { Pick } from '@/components/menu/parts';
import { useSave } from '@/components/settings/form';
import { useSetup } from '@/components/settings/setup';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { typedAmount, typedWhole } from '@/lib/menu-rules';
import { numberProblem, presetBody, previewFee, type PresetValues } from '@/lib/settings-rules';
import { space } from '@/lib/theme';

const text = (p: PresetValues) => ({ radius: String(p.radiusKm), fee: String(p.baseFee), free: p.freeAbove === null ? '' : String(p.freeAbove), min: p.minOrder === null ? '' : String(p.minOrder), eta: String(p.etaMinutes), slabs: p.slabs.map((s) => ({ km: String(s.uptoKm), fee: String(s.fee) })) });

export default function SetupZone() {
  const { branch: branchId } = useLocalSearchParams<{ branch: string }>();
  const load = useSetup();
  const router = useRouter();
  const b = load.data?.branches.find((x) => x.id === branchId);
  const presets = load.data?.deliveryPresets ?? [];
  const [typed, setTyped] = useState<{ id: string; name: string } & ReturnType<typeof text> | null>(null);
  const [trial, setTrial] = useState({ km: '', order: '' });
  const { busy, save } = useSave(!!typed);
  const choose = (id: string) => { const p = presets.find((x) => x.id === id); if (p) setTyped({ id, name: p.title, ...text(p.values) }); };
  const f = typed;
  const set = (p: Partial<NonNullable<typeof typed>>) => setTyped((now) => now && { ...now, ...p });
  const bad = f && {
    radius: numberProblem(f.radius, 0.1, 50), fee: numberProblem(f.fee, 0, 100000), free: f.free ? numberProblem(f.free, 1, 1000000) : null, min: f.min ? numberProblem(f.min, 0, 1000000) : null, eta: numberProblem(f.eta, 1, 600, true),
    slabs: f.slabs.some((s) => numberProblem(s.km, 0.1, 50) || numberProblem(s.fee, 0, 100000)) ? 'Fill in every distance and charge.' : null,
  };
  const ok = bad && !Object.values(bad).some(Boolean);
  const values: PresetValues | null = f && ok ? { radiusKm: Number(f.radius), baseFee: Number(f.fee), freeAbove: f.free ? Number(f.free) : null, minOrder: f.min ? Number(f.min) : null, etaMinutes: Number(f.eta), slabs: f.slabs.map((s) => ({ uptoKm: Number(s.km), fee: Number(s.fee) })) } : null;
  const pays = values && trial.km && trial.order ? previewFee(values, Number(trial.km), Number(trial.order)) : undefined;

  return (
    <Screen title="Delivery area" back load={load} footer={f && <Button title="Add this area" busy={busy} disabled={!values || !f.name.trim()} onPress={() => values && b && void save(() => api('/api/admin/delivery-zones', { json: presetBody(values, { id: b.id, lat: b.latitude!, lng: b.longitude! }, f.name.trim()) }), 'Delivery area added')} />}>
      {!b ? <Empty icon="business-outline" title="This branch was not found" /> : b.latitude === null || b.longitude === null ? (
        <Empty icon="location-outline" title="Set the map pin first" body="The delivery area is a circle around the branch." action={<Button title="Set the pin" onPress={() => router.replace(`/r/settings/branch-address?id=${b.id}` as never)} />} />
      ) : (
        <>
          <Txt v="title" translate="no">{b.name}</Txt>
          <Card style={{ gap: space.md }}>
            <Pick label="Start from" value={f?.id ?? null} options={presets.map((p) => ({ id: p.id, label: p.title, sub: p.summary }))} onChange={choose} />
            <Button kind="plain" icon="map-outline" title="Draw it on the map instead" onPress={() => router.replace(`/r/settings/zone?branch=${b.id}` as never)} />
          </Card>
          {f && bad && (
            <>
              <Card style={{ gap: space.lg }}>
                <Field label="Name" value={f.name} maxLength={80} onChangeText={(name) => set({ name })} />
                <Field label="How far you deliver (km)" value={f.radius} keyboardType="decimal-pad" maxLength={5} error={bad.radius} onChangeText={(t) => set({ radius: typedAmount(t) })} />
                <Field label="Delivery charge (₹)" value={f.fee} keyboardType="decimal-pad" maxLength={8} error={bad.fee} onChangeText={(t) => set({ fee: typedAmount(t) })} />
                <Field label="Free delivery from (₹)" hint="Empty: never free." value={f.free} keyboardType="decimal-pad" maxLength={8} error={bad.free} onChangeText={(t) => set({ free: typedAmount(t) })} />
                <Field label="Smallest order (₹)" hint="Empty: no smallest order." value={f.min} keyboardType="decimal-pad" maxLength={8} error={bad.min} onChangeText={(t) => set({ min: typedAmount(t) })} />
                <Field label="Delivery time shown (minutes)" value={f.eta} keyboardType="number-pad" maxLength={3} error={bad.eta} onChangeText={(t) => set({ eta: typedWhole(t) })} />
              </Card>
              <Card style={{ gap: space.md }}>
                <Txt v="heading">Extra charge for distance</Txt>
                <Txt v="small" color="muted">Added to the delivery charge, by the distance from the branch.</Txt>
                {f.slabs.map((s, i) => {
                  const change = (p: Partial<typeof s>) => set({ slabs: f.slabs.map((x, n) => (n === i ? { ...x, ...p } : x)) });
                  return (
                    <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
                      <View style={{ flex: 1 }}><Field label="Up to (km)" value={s.km} keyboardType="decimal-pad" maxLength={5} onChangeText={(t) => change({ km: typedAmount(t) })} /></View>
                      <View style={{ flex: 1 }}><Field label="Extra (₹)" value={s.fee} keyboardType="decimal-pad" maxLength={8} onChangeText={(t) => change({ fee: typedAmount(t) })} /></View>
                      <IconButton icon="trash-outline" label="Remove this distance" tone="danger" onPress={() => set({ slabs: f.slabs.filter((_, n) => n !== i) })} />
                    </View>
                  );
                })}
                {bad.slabs && <Txt v="small" color="danger">{bad.slabs}</Txt>}
                <Button kind="outline" icon="add" title="Add a distance" onPress={() => set({ slabs: [...f.slabs, { km: '', fee: '' }] })} />
              </Card>
              <Card style={{ gap: space.md }}>
                <Txt v="heading">Try it</Txt>
                <Field label="Distance of the customer (km)" value={trial.km} keyboardType="decimal-pad" maxLength={5} onChangeText={(t) => setTrial({ ...trial, km: typedAmount(t) })} />
                <Field label="Amount of the order (₹)" value={trial.order} keyboardType="decimal-pad" maxLength={8} onChangeText={(t) => setTrial({ ...trial, order: typedAmount(t) })} />
                {pays !== undefined && pays !== null && <Txt v="strong" accessibilityLiveRegion="polite">{`The customer pays ${money(pays.fee)} for delivery.`}</Txt>}
                {pays?.belowMinimum && <Txt color="danger">The order is too small, so it is refused.</Txt>}
                {pays === null && <Txt color="danger">This customer is too far away.</Txt>}
              </Card>
            </>
          )}
        </>
      )}
    </Screen>
  );
}
