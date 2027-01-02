import { useState } from 'react';
import { Button, Card, Field, Screen, Txt } from '@/components/ui';
import { Note } from '@/components/menu/parts';
import { useEdit, useSave } from '@/components/settings/form';
import { PictureField } from '@/components/settings/photo';
import { api } from '@/lib/api';
import { useSettings } from '@/lib/settings';
import { space } from '@/lib/theme';

export default function Profile() {
  const load = useSettings();
  const r = load.data?.restaurant;
  const { v, dirty, set } = useEdit(r && {
    name: r.name, cuisine: r.cuisine ?? '', tagline: r.tagline ?? '', description: r.description ?? '', contactPhone: r.contactPhone ?? '', contactEmail: r.contactEmail ?? '', logoUrl: r.logoUrl ?? '', coverImageUrl: r.coverImageUrl ?? '',
  });
  const { busy, errors, save } = useSave(dirty);
  const [sending, setSending] = useState(0);
  const onBusy = (b: boolean) => setSending((n) => n + (b ? 1 : -1));
  // The route empties every field that is missing, so all of them go along.
  const go = () => save(() => api('/api/admin/settings/branding', { method: 'PATCH', json: v }), 'Restaurant details saved');

  return (
    <Screen title="Name, logo and contact" back load={load} footer={<Button title="Save" busy={busy} disabled={!dirty || sending > 0 || (v?.name.trim().length ?? 0) < 2} onPress={() => void go()} />}>
      {v && r && (
        <>
          <Card style={{ gap: space.lg }}>
            <Txt v="heading">What customers see</Txt>
            <Field label="Restaurant name" value={v.name} maxLength={80} error={v.name.trim().length < 2 ? 'At least 2 letters.' : errors.name} onChangeText={(name) => set({ name })} />
            <Field label="Cuisine" value={v.cuisine} maxLength={80} error={errors.cuisine} onChangeText={(cuisine) => set({ cuisine })} />
            <Field label="Short line under the name" value={v.tagline} maxLength={160} error={errors.tagline} onChangeText={(tagline) => set({ tagline })} />
            <Field label="About the restaurant" hint="Shown at the bottom of your page, unless the page has its own footer text." value={v.description} maxLength={2000} error={errors.description} multiline style={{ minHeight: 110, textAlignVertical: 'top' }} onChangeText={(description) => set({ description })} />
          </Card>
          <Card style={{ gap: space.lg }}>
            <Txt v="heading">Pictures</Txt>
            <PictureField label="Logo" hint="A square picture, best at 512 by 512 or larger." aspect={[1, 1]} folder={`restaurants/${r.slug}/logo`} value={v.logoUrl} onChange={(logoUrl) => set({ logoUrl })} onBusy={onBusy} />
            <PictureField label="Large photo on top" hint="A wide picture, best at 1920 by 1080." aspect={[16, 9]} folder={`restaurants/${r.slug}/cover`} value={v.coverImageUrl} onChange={(coverImageUrl) => set({ coverImageUrl })} onBusy={onBusy} />
          </Card>
          <Card style={{ gap: space.lg }}>
            <Txt v="heading">Contact for Flavrly</Txt>
            <Note tone="info">Customers do not see these. Each branch has its own phone number for customers and riders.</Note>
            <Field label="Phone" hint="Order alerts can go to this number." value={v.contactPhone} maxLength={40} keyboardType="phone-pad" error={errors.contactPhone} onChangeText={(contactPhone) => set({ contactPhone })} />
            <Field label="Email" value={v.contactEmail} maxLength={254} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} error={errors.contactEmail} onChangeText={(contactEmail) => set({ contactEmail })} />
          </Card>
        </>
      )}
    </Screen>
  );
}
