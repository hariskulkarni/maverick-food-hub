import { useLocalSearchParams } from 'expo-router';
import { Button, Card, Field, Screen, Txt } from '@/components/ui';
import { Note } from '@/components/menu/parts';
import { useEdit, useSave } from '@/components/settings/form';
import { PinPicker } from '@/components/settings/pin';
import { api } from '@/lib/api';
import { useBranch } from '@/lib/settings';
import { space } from '@/lib/theme';

export default function BranchAddress() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { load, branch: b } = useBranch(id);
  // 0,0 is the sea off Africa: old rows used it for "no pin".
  const pin = b && b.latitude != null && b.longitude != null && (b.latitude !== 0 || b.longitude !== 0) ? { lat: b.latitude, lng: b.longitude } : null;
  const { v, changed, dirty, set } = useEdit(b && { name: b.name, phone: b.phone ?? '', line1: b.line1, city: b.city, state: b.state ?? '', postalCode: b.postalCode, country: b.country ?? '', pin });
  const { busy, errors, save } = useSave(dirty);
  const json = () => { const { pin: p, ...rest } = changed; return { ...rest, ...(p ? { latitude: p.lat, longitude: p.lng } : {}) }; };
  const need = (t: string | undefined) => (t?.trim() ? undefined : 'This cannot be empty.');

  return (
    <Screen title="Name, address and map pin" back load={load}
      footer={<Button title="Save" busy={busy} disabled={!v || !dirty || !v.name.trim() || !v.line1.trim() || !v.city.trim()} onPress={() => void save(() => api(`/api/admin/settings/branch/${id}`, { method: 'PATCH', json: json() }), 'Branch saved')} />}>
      {v && (
        <>
          <Card style={{ gap: space.lg }}>
            <Field label="Branch name" value={v.name} maxLength={80} error={need(v.name) ?? errors.name} onChangeText={(name) => set({ name })} />
            <Field label="Phone of this branch" hint="Customers see it on your page and can call it." value={v.phone} maxLength={40} keyboardType="phone-pad" error={errors.phone} onChangeText={(phone) => set({ phone })} />
          </Card>
          <Card style={{ gap: space.lg }}>
            <Txt v="heading">Place on the map</Txt>
            {!v.pin && <Note>This branch is not on the map. Delivery orders are refused until you set the pin or draw a delivery zone. Pickup keeps working.</Note>}
            <PinPicker pin={v.pin} address={`${v.line1} ${v.city} ${v.postalCode}`} onPin={(p) => set({ pin: p })}
              onAddress={(a) => set({ ...(a.line1 ? { line1: a.line1 } : {}), ...(a.city ? { city: a.city } : {}), ...(a.state ? { state: a.state } : {}), ...(a.postalCode ? { postalCode: a.postalCode } : {}) })} />
          </Card>
          <Card style={{ gap: space.lg }}>
            <Txt v="heading">Address</Txt>
            <Field label="Building and street" value={v.line1} maxLength={200} error={need(v.line1) ?? errors.line1} onChangeText={(line1) => set({ line1 })} />
            <Field label="City" value={v.city} maxLength={80} error={need(v.city) ?? errors.city} onChangeText={(city) => set({ city })} />
            <Field label="State" value={v.state} maxLength={80} error={errors.state} onChangeText={(state) => set({ state })} />
            <Field label="PIN code" value={v.postalCode} maxLength={6} keyboardType="number-pad" error={errors.postalCode} onChangeText={(postalCode) => set({ postalCode })} />
            <Field label="Country" value={v.country} maxLength={4} autoCapitalize="characters" error={errors.country} onChangeText={(country) => set({ country })} />
          </Card>
        </>
      )}
    </Screen>
  );
}
