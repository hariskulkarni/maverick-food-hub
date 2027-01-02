import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Card, Field, Row, Screen, Txt } from '@/components/ui';
import { useEdit, useSave } from '@/components/settings/form';
import { api } from '@/lib/api';
import { typedAmount } from '@/lib/menu-rules';
import { numberProblem } from '@/lib/settings-rules';
import { useBranch } from '@/lib/settings';
import { space } from '@/lib/theme';

const FIELDS = [
  { key: 'baseDeliveryFee', label: 'Delivery charge (₹)', max: 5000, hint: 'Every delivery order pays this.' },
  { key: 'perKmDeliveryFee', label: 'Extra for each km (₹)', max: 500 },
  { key: 'serviceRadiusKm', label: 'Deliver up to (km)', max: 100, hint: 'Used when the branch has no delivery zones.' },
  { key: 'packagingFee', label: 'Packing charge for each order (₹)', max: 1000 },
  { key: 'taxRatePct', label: 'Tax on food (%)', max: 50 },
] as const;

export default function BranchFees() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { load, branch: b } = useBranch(id);
  const { v, changed, dirty, set } = useEdit(b && { baseDeliveryFee: String(b.baseDeliveryFee), perKmDeliveryFee: String(b.perKmDeliveryFee), serviceRadiusKm: String(b.serviceRadiusKm), packagingFee: String(b.packagingFee), taxRatePct: String(b.taxRatePct) });
  const { busy, errors, save } = useSave(dirty);
  const wrong = (key: (typeof FIELDS)[number]['key'], max: number) => (v && key in changed ? numberProblem(v[key], 0, max) : null);
  const json = () => Object.fromEntries(Object.entries(changed).map(([k, x]) => [k, Number(x)]));

  return (
    <Screen title="Charges and tax" back load={load}
      footer={<Button title="Save" busy={busy} disabled={!dirty || FIELDS.some((f) => wrong(f.key, f.max))} onPress={() => void save(() => api(`/api/admin/settings/branch/${id}`, { method: 'PATCH', json: json() }), 'Charges saved')} />}>
      {v && b && (
        <>
          <Txt v="heading" translate="no">{b.name}</Txt>
          <Card style={{ gap: space.lg }}>
            {FIELDS.map((f) => <Field key={f.key} label={f.label} hint={'hint' in f ? f.hint : undefined} value={v[f.key]} keyboardType="decimal-pad" maxLength={8} error={wrong(f.key, f.max) ?? errors[f.key]} onChangeText={(t) => set({ [f.key]: typedAmount(t) })} />)}
          </Card>
          <Row icon="map-outline" title="Delivery zones" sub="A zone has its own charge, which counts instead of these" onPress={() => router.push(`/r/settings/zones?branch=${b.id}` as never)} />
        </>
      )}
    </Screen>
  );
}
