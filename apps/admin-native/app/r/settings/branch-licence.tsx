import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Badge, Button, Card, Field, Screen, Toggle, Txt } from '@/components/ui';
import { Pick } from '@/components/menu/parts';
import { useEdit, useSave } from '@/components/settings/form';
import { PictureField } from '@/components/settings/photo';
import { api } from '@/lib/api';
import { dateFromTyped, dateToTyped } from '@/lib/map-core';
import { typedWhole } from '@/lib/menu-rules';
import { useBranch } from '@/lib/settings';
import { space } from '@/lib/theme';

const KINDS = [{ id: 'none', label: 'Not chosen' }, { id: 'Registration', label: 'Registration (Basic)' }, { id: 'State', label: 'State Licence' }, { id: 'Central', label: 'Central Licence' }];
const DATES = ['fssaiIssuedOn', 'fssaiRenewedOn', 'fssaiExpiresOn', 'fssaiCheckedOn'] as const;
type DateKey = (typeof DATES)[number];

export default function BranchLicence() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { load, branch: b } = useBranch(id);
  const { v, changed, dirty, set } = useEdit(b && {
    fssaiLicenseNumber: b.fssaiLicenseNumber ?? '', fssaiLicenseType: b.fssaiLicenseType ?? '', fssaiLicenseHolder: b.fssaiLicenseHolder ?? '', fssaiLicenseAddress: b.fssaiLicenseAddress ?? '',
    fssaiIssuedOn: dateToTyped(b.fssaiIssuedOn), fssaiRenewedOn: dateToTyped(b.fssaiRenewedOn), fssaiExpiresOn: dateToTyped(b.fssaiExpiresOn), fssaiCheckedOn: dateToTyped(b.fssaiCheckedOn),
    fssaiLicenseImageUrl: b.fssaiLicenseImageUrl ?? '', fssaiLicenseNotes: b.fssaiLicenseNotes ?? '', noEnd: !b.fssaiExpiresOn && !!b.fssaiCheckedOn,
  });
  const { busy, errors, save } = useSave(dirty);
  const [sending, setSending] = useState(false);
  const number = v?.fssaiLicenseNumber ?? '';
  const badNumber = 'fssaiLicenseNumber' in changed && (number.length !== 14 || !/^[12]/.test(number)) ? (number.length !== 14 ? `The number has 14 digits. You typed ${number.length}.` : 'The number starts with 1 (licence) or 2 (registration).') : null;
  const badDate = (k: DateKey) => (v?.[k] && !dateFromTyped(v[k]) ? 'Type the day, month and year, for example 31/12/2027.' : null);
  const [today] = useState(() => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10));
  const future = v?.noEnd && (dateFromTyped(v.fssaiCheckedOn) ?? '') > today ? 'This day is in the future.' : null;
  const order = v && !v.noEnd && v.fssaiIssuedOn && v.fssaiExpiresOn && (dateFromTyped(v.fssaiIssuedOn) ?? '') > (dateFromTyped(v.fssaiExpiresOn) ?? '9') ? 'The issue date is after the end date.' : null;
  const json = () => {
    const { noEnd: _, ...rest } = changed;
    const out: Record<string, unknown> = { ...rest };
    for (const k of DATES) if (k in out) out[k] = v![k] ? dateFromTyped(v![k]) : '';
    // A licence has an end date, or the day it was seen as active: never both.
    if ('noEnd' in changed || 'fssaiLicenseNumber' in changed) Object.assign(out, v!.noEnd ? { fssaiExpiresOn: '', fssaiCheckedOn: dateFromTyped(v!.fssaiCheckedOn) ?? '' } : { fssaiExpiresOn: dateFromTyped(v!.fssaiExpiresOn) ?? '', fssaiCheckedOn: '' });
    return out;
  };
  const missing = v && number && (v.noEnd ? !v.fssaiCheckedOn : !v.fssaiExpiresOn) ? (v.noEnd ? 'Type the day you saw the licence as active.' : 'Type the end date, or switch on "No end date".') : null;
  const date = (k: DateKey, label: string, extra: { hint?: string; error?: string | null } = {}) => v && <Field label={label} placeholder="DD/MM/YYYY" value={v[k]} maxLength={10} keyboardType="numbers-and-punctuation" hint={extra.hint} error={badDate(k) ?? extra.error ?? errors[k]} onChangeText={(t) => set({ [k]: t })} />;

  return (
    <Screen title="Food licence (FSSAI)" back load={load}
      footer={<>
        {missing && dirty && <Txt v="small" color="danger">{missing}</Txt>}
        <Button title="Save licence" busy={busy} disabled={!dirty || sending || !!badNumber || !!missing || !!future || !!order || DATES.some((k) => badDate(k))} onPress={() => void save(() => api(`/api/admin/settings/branch/${id}`, { method: 'PATCH', json: json() }), 'Food licence saved')} />
      </>}>
      {v && b && (
        <>
          <Txt v="heading" translate="no">{b.name}</Txt>
          <Badge text={b.licence.label} tone={b.licence.state === 'valid' ? 'success' : b.licence.state === 'expired' ? 'danger' : 'warning'} icon="document-text-outline" />
          <Card style={{ gap: space.lg }}>
            <Field label="Licence number" hint="14 digits, printed on the licence." value={number} maxLength={14} keyboardType="number-pad" error={badNumber ?? errors.fssaiLicenseNumber} onChangeText={(t) => set({ fssaiLicenseNumber: typedWhole(t), fssaiCheckedOn: '' })} />
            <Pick label="Kind of licence" value={v.fssaiLicenseType || 'none'} options={KINDS.some((k) => k.id === (v.fssaiLicenseType || 'none')) ? KINDS : [...KINDS, { id: v.fssaiLicenseType, label: v.fssaiLicenseType, raw: true }]} onChange={(t) => set({ fssaiLicenseType: t === 'none' ? '' : t })} />
            <Field label="Name on the licence" value={v.fssaiLicenseHolder} maxLength={160} error={errors.fssaiLicenseHolder} onChangeText={(fssaiLicenseHolder) => set({ fssaiLicenseHolder })} />
            <Field label="Address on the licence" value={v.fssaiLicenseAddress} maxLength={400} multiline error={errors.fssaiLicenseAddress} onChangeText={(fssaiLicenseAddress) => set({ fssaiLicenseAddress })} />
          </Card>
          <Card style={{ gap: space.lg }}>
            <Toggle title="No end date" sub="For a licence that has no end date printed on it." value={v.noEnd} onChange={(noEnd) => set({ noEnd })} />
            {v.noEnd
              ? date('fssaiCheckedOn', 'Seen as active on', { error: future, hint: 'Search the number on foscos.fssai.gov.in and enter the day you saw it as active.' })
              : date('fssaiExpiresOn', 'Valid until', { error: order, hint: 'We will warn you from 30 days before this date, in the app, by email and by SMS.' })}
            {date('fssaiIssuedOn', 'Issued on')}
            {date('fssaiRenewedOn', 'Last renewed on')}
          </Card>
          <Card style={{ gap: space.lg }}>
            <PictureField label="Photo of the licence" hint="Shown on your page, so customers can check it." aspect={null} folder="food-licenses" value={v.fssaiLicenseImageUrl} onChange={(fssaiLicenseImageUrl) => set({ fssaiLicenseImageUrl })} onBusy={setSending} />
            <Field label="Notes" value={v.fssaiLicenseNotes} maxLength={500} multiline error={errors.fssaiLicenseNotes} onChangeText={(fssaiLicenseNotes) => set({ fssaiLicenseNotes })} />
          </Card>
        </>
      )}
    </Screen>
  );
}
