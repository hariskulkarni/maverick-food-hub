import { Button, Card, Field, Screen, Txt } from '@/components/ui';
import { useEdit, useSave } from '@/components/settings/form';
import { SETUP, useSetup } from '@/components/settings/setup';
import { api } from '@/lib/api';
import { space } from '@/lib/theme';

export default function Tax() {
  const load = useSetup();
  const r = load.data?.restaurant;
  const { v, dirty, set } = useEdit(r && { legalName: r.legalName ?? '', gstin: r.gstin ?? '', pan: r.pan ?? '' });
  const { busy, errors, save } = useSave(dirty);
  return (
    <Screen title="Business name, GSTIN and PAN" back load={load} footer={<Button title="Save" busy={busy} disabled={!dirty} onPress={() => void save(() => api(`${SETUP}/legal`, { method: 'PATCH', json: v }), 'Tax details saved')} />}>
      {v && (
        <Card style={{ gap: space.lg }}>
          <Txt color="muted">They are printed on your payout statements. Leave empty what you do not have.</Txt>
          <Field label="Legal business name" hint="As on your GST or PAN papers. Customers see it on your page." value={v.legalName} maxLength={160} error={errors.legalName} onChangeText={(legalName) => set({ legalName })} />
          <Field label="GSTIN" hint="15 letters and digits. Customers see it on your page." value={v.gstin} maxLength={15} autoCapitalize="characters" autoCorrect={false} error={errors.gstin} onChangeText={(t) => set({ gstin: t.toUpperCase() })} />
          <Field label="PAN" hint="10 letters and digits." value={v.pan} maxLength={10} autoCapitalize="characters" autoCorrect={false} error={errors.pan} onChangeText={(t) => set({ pan: t.toUpperCase() })} />
        </Card>
      )}
    </Screen>
  );
}
