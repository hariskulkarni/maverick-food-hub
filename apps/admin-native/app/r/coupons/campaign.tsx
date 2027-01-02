import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Heading, Line, useForm, useRun } from '@/components/coupons/parts';
import { Note, Segments } from '@/components/menu/parts';
import { WhenField } from '@/components/offers/when-field';
import { Button, Card, Empty, Field, Screen, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { campaignBody, campaignDraft, campaignErrors, campaignOff, num, period, times, type Campaign, type Campaigns } from '@/lib/coupons';
import { money } from '@/lib/format';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

export default function EditCampaign() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const load = useLoad<Campaigns>(id ? '/api/app/admin/coupons/campaigns' : null);
  const campaign = load.data?.campaigns.find((x) => x.id === id);
  if (id && !campaign) return <Screen title="Coupon campaign" back load={load}><Empty icon="ticket-outline" title="This campaign no longer exists" /></Screen>;
  return <Form key={id ?? 'new'} campaign={campaign} />;
}

function Form({ campaign: c }: { campaign?: Campaign }) {
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const { busy, run } = useRun();
  const isNew = !c;
  const { d, put, err, ok, dirty, leave } = useForm(campaignDraft(c), (x) => campaignErrors(x, isNew));
  const path = `/api/admin/coupon-campaigns${c ? `/${c.id}` : ''}`;
  const end = (said: string) => { toast(said); leave(() => router.back()); };
  const save = () => ok() && run('save', async () => { await api(path, { method: c ? 'PATCH' : 'POST', json: campaignBody(d, isNew) }); end(c ? 'Campaign saved' : 'Campaign created'); }, isNew);
  async function stop() {
    if ((await ask({ title: `Deactivate the campaign ${c!.name}?`, body: 'The linked coupon stops working immediately. Past redemptions stay intact.', yes: 'Deactivate', danger: true })) === null) return;
    await run('stop', async () => { await api(path, { method: 'DELETE' }); end('Campaign deactivated'); });
  }
  const value = num(d.value);
  const off = value > 0 && campaignOff({ discountType: d.type, discountValue: value, maxDiscount: (d.type === 'PERCENTAGE' && num(d.cap)) || null });

  return (
    <Screen title={c ? 'Edit campaign' : 'New coupon campaign'} back footer={<Button title={c ? 'Save changes' : 'Create campaign'} busy={busy === 'save'} disabled={!!busy || (!isNew && !dirty)} onPress={() => void save()} />}>
      {!c || c.channel === 'DINE_IN_TO_ONLINE'
        ? <Note tone="info">You give the code to guests at the table: print the poster or write the code on the bill. They type it at online checkout next time.</Note>
        : <Note>Dine-in redemption isn’t live yet — this offer won’t apply to any order.</Note>}
      <Field label="Internal name" value={d.name} error={err('name')} onChangeText={(name) => put({ name })} maxLength={200} hint="e.g. Diwali dine-in → online push" />
      <Field label="Customer-facing description" value={d.description} onChangeText={(description) => put({ description })} maxLength={1000} multiline />

      {c ? (
        <Card>
          <Heading>Fixed since it was made</Heading>
          <Line label="Code" value={c.offer?.code ?? c.codePrefix} raw />
          <Line label="Discount" value={campaignOff(c)} />
          <Line label="Min order" value={c.minOrderAmount ? money(c.minOrderAmount) : '—'} />
          <Line label="Each customer" value={times(c.perUserLimit)} />
          <Line label="Total uses" value={c.maxUses ? String(c.maxUses) : 'No limit'} />
          <Line label="Valid" value={period(c.validFrom, c.expiresAt)} />
        </Card>
      ) : (
        <>
          <Field label="Code prefix" value={d.prefix} error={err('prefix')} onChangeText={(v) => put({ prefix: v.toUpperCase().replace(/[^A-Z0-9]/g, '') })} maxLength={16} autoCapitalize="characters" autoCorrect={false}
            hint={d.type === 'PERCENTAGE' ? 'Letters and numbers. Flavrly adds 4 numbers, for example EATIN → EATIN2042.' : 'Letters and numbers. This is the whole code.'} />
          <Heading>Discount</Heading>
          <Segments label="Discount type" value={d.type} options={[{ id: 'PERCENTAGE', label: 'Percentage' }, { id: 'FIXED', label: 'Flat ₹ off' }]} onChange={(type) => put({ type })} />
          <Field label={d.type === 'PERCENTAGE' ? 'Percent off (%)' : 'Flat off (₹)'} value={d.value} error={err('value')} onChangeText={(v) => put({ value: v })} keyboardType="decimal-pad" />
          {d.type === 'PERCENTAGE' && <Field label="Max discount (₹)" value={d.cap} error={err('cap')} onChangeText={(cap) => put({ cap })} keyboardType="decimal-pad" hint="Leave empty for no limit." />}
          <Heading>Who can use it, and when</Heading>
          <Field label="Min order (₹)" value={d.min} error={err('min')} onChangeText={(min) => put({ min })} keyboardType="decimal-pad" hint="Leave empty for no minimum." />
          <Field label="Per-user limit" value={d.perUser} error={err('perUser')} onChangeText={(perUser) => put({ perUser })} keyboardType="number-pad" />
          <Field label="Total uses" value={d.uses} error={err('uses')} onChangeText={(uses) => put({ uses })} keyboardType="number-pad" hint="Leave empty for no limit." />
          <WhenField label="Valid from" value={d.from} onChange={(from) => put({ from })} empty="From now on" />
          <WhenField label="Expires at" value={d.to} error={err('to')} onChange={(to) => put({ to })} empty="No end" atEnd />
        </>
      )}

      <Heading>Distribution tracking</Heading>
      <Field label="How many codes will you hand out?" value={d.given} error={err('given')} onChangeText={(given) => put({ given })} keyboardType="number-pad" hint="Used to work out the conversion rate. Update it whenever you hand out more. Flavrly does not print or send the code for you." />
      {c ? <Segments label="Status" value={d.status} options={[{ id: 'ACTIVE', label: 'Active' }, { id: 'PAUSED', label: 'Paused' }, { id: 'DRAFT', label: 'Draft' }]} onChange={(status) => put({ status })} /> : null}
      {c?.status === 'ACTIVE' && <Button kind="outline" icon="trash-outline" title="Deactivate" busy={busy === 'stop'} disabled={!!busy} onPress={() => void stop()} />}

      {(!c || c.channel === 'DINE_IN_TO_ONLINE') && (
        <Card>
          <Heading>Example of what you can print for your guests</Heading>
          <View style={{ alignItems: 'center', gap: space.xs, paddingVertical: space.sm }}>
            <Txt v="small" color="muted">Thanks for dining with us</Txt>
            <Txt v="strong" style={{ textAlign: 'center' }}>{off ? `${off} your next online order` : 'Set a discount value to see the preview'}</Txt>
            <Txt v="title" color="primary" translate="no">{c?.offer?.code ?? (d.prefix || 'CODE')}</Txt>
            {num(d.min) > 0 && <Txt v="small" color="muted">{`Minimum order ${money(num(d.min))}.`}</Txt>}
          </View>
        </Card>
      )}
    </Screen>
  );
}
