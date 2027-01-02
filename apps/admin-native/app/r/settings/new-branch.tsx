import { useRouter } from 'expo-router';
import { Button, Card, Field, Screen, Txt } from '@/components/ui';
import { Note } from '@/components/menu/parts';
import { useEdit, useSave } from '@/components/settings/form';
import { api } from '@/lib/api';
import { typedAmount } from '@/lib/menu-rules';
import { numberProblem } from '@/lib/settings-rules';
import { space } from '@/lib/theme';

/** The website starts a new branch with the same charges. */
const START = { name: '', line1: '', city: '', state: '', postalCode: '', phone: '', email: '', taxRatePct: '5', baseDeliveryFee: '40', perKmDeliveryFee: '8', serviceRadiusKm: '7' };
const NUMBERS = [['baseDeliveryFee', 'Delivery charge (₹)', 5000], ['perKmDeliveryFee', 'Extra for each km (₹)', 500], ['serviceRadiusKm', 'Deliver up to (km)', 100], ['taxRatePct', 'Tax on food (%)', 50]] as const;

export default function NewBranch() {
  const router = useRouter();
  const { v, dirty, set } = useEdit(START);
  const { busy, errors, save, leave } = useSave(dirty);
  if (!v) return null;
  const ready = v.name.trim().length > 1 && v.line1.trim() && v.city.trim() && /^[1-9]\d{5}$/.test(v.postalCode) && !NUMBERS.some(([k, , max]) => numberProblem(v[k], 0, max));
  const go = async () => {
    let id: string | undefined;
    const json = { ...v, ...Object.fromEntries(NUMBERS.map(([k]) => [k, Number(v[k])])) };
    const ok = await save(async () => { const r = await api<{ id: string }>('/api/admin/branches', { json }); id = r.id; }, 'Branch added. Now set its map pin and its food licence.', 'stay');
    if (ok) leave(() => router.replace((id ? `/r/settings/branch?id=${id}` : '/r/settings/branches') as never));
  };
  return (
    <Screen title="Add a branch" back footer={<Button title="Add this branch" busy={busy} disabled={!ready} onPress={() => void go()} />}>
      <Note tone="info">A new branch is open from 11 AM to 11 PM every day, and delivery starts after you set its map pin. You can change all of it next.</Note>
      <Card style={{ gap: space.lg }}>
        <Field label="Branch name" hint="Usually the area. Your restaurant's name is put before it." value={v.name} maxLength={80} error={errors.name} onChangeText={(name) => set({ name })} />
        <Field label="Building and street" value={v.line1} maxLength={200} error={errors.line1} onChangeText={(line1) => set({ line1 })} />
        <Field label="City" value={v.city} maxLength={80} error={errors.city} onChangeText={(city) => set({ city })} />
        <Field label="State" value={v.state} maxLength={80} error={errors.state} onChangeText={(state) => set({ state })} />
        <Field label="PIN code" value={v.postalCode} maxLength={6} keyboardType="number-pad" error={v.postalCode.length === 6 && !/^[1-9]/.test(v.postalCode) ? 'A PIN code does not start with 0.' : errors.postalCode} onChangeText={(t) => set({ postalCode: t.replace(/\D/g, '') })} />
        <Field label="Phone of this branch" value={v.phone} maxLength={40} keyboardType="phone-pad" error={errors.phone} onChangeText={(phone) => set({ phone })} />
        <Field label="Email of this branch" value={v.email} maxLength={200} keyboardType="email-address" autoCapitalize="none" error={errors.email} onChangeText={(email) => set({ email })} />
      </Card>
      <Card style={{ gap: space.lg }}>
        <Txt v="heading">Charges and tax</Txt>
        {NUMBERS.map(([k, label, max]) => <Field key={k} label={label} value={v[k]} keyboardType="decimal-pad" maxLength={8} error={numberProblem(v[k], 0, max) ?? errors[k]} onChangeText={(t) => set({ [k]: typedAmount(t) })} />)}
      </Card>
    </Screen>
  );
}
