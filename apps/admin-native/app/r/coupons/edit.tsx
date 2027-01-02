import { useLocalSearchParams, useRouter } from 'expo-router';
import { Heading, useForm, useRun } from '@/components/coupons/parts';
import { Segments } from '@/components/menu/parts';
import { WhenField } from '@/components/offers/when-field';
import { Button, Card, Empty, Field, Screen, Toggle, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { cleanCode, couponBody, couponDraft, couponErrors, type Coupon } from '@/lib/coupons';
import { useLoad } from '@/lib/use-load';

export default function EditCoupon() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const load = useLoad<{ coupons: Coupon[] }>(id ? '/api/admin/coupons' : null);
  const coupon = load.data?.coupons.find((x) => x.id === id);
  if (id && !coupon) return <Screen title="Coupon" back load={load}><Empty icon="pricetag-outline" title="This coupon no longer exists" /></Screen>;
  return <Form key={id ?? 'new'} coupon={coupon} />;
}

function Form({ coupon }: { coupon?: Coupon }) {
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const { busy, run } = useRun();
  const { d, put, err, ok, dirty, leave } = useForm(couponDraft(coupon), couponErrors);
  const path = `/api/admin/coupons${coupon ? `/${coupon.id}` : ''}`;
  const end = (said: string) => { toast(said); leave(() => router.back()); };
  const save = () => ok() && run('save', async () => { await api(path, { method: coupon ? 'PATCH' : 'POST', json: couponBody(d) }); end(coupon ? 'Coupon saved' : 'Coupon created'); }, !coupon);
  async function stop() {
    if ((await ask({ title: `Deactivate the coupon ${coupon!.code}?`, body: 'Customers can no longer use it. Orders that used it stay as they are.', yes: 'Deactivate', danger: true })) === null) return;
    await run('stop', async () => { await api(path, { method: 'DELETE' }); end('Coupon deactivated'); });
  }

  return (
    <Screen title={coupon?.code ?? 'New coupon'} back footer={<Button title={coupon ? 'Save changes' : 'Create coupon'} busy={busy === 'save'} disabled={!!busy || (!!coupon && !dirty)} onPress={() => void save()} />}>
      <Field label="Code" value={d.code} error={err('code')} onChangeText={(v) => put({ code: cleanCode(v) })} maxLength={40} autoCapitalize="characters" autoCorrect={false} />
      <Field label="Description" value={d.description} onChangeText={(description) => put({ description })} maxLength={480} multiline hint="What customers see (e.g. 'Welcome offer — ₹50 off')" />

      <Heading>Discount</Heading>
      <Segments label="Discount type" value={d.kind} options={[{ id: 'FLAT', label: 'Flat amount' }, { id: 'PERCENT', label: 'Percentage' }]} onChange={(kind) => put({ kind })} />
      {d.kind === 'FLAT' ? <Field label="Flat off (₹)" value={d.flat} error={err('flat')} onChangeText={(flat) => put({ flat })} keyboardType="decimal-pad" />
        : <>
          <Field label="Percent off (%)" value={d.percent} error={err('percent')} onChangeText={(percent) => put({ percent })} keyboardType="decimal-pad" />
          <Field label="Cap (max ₹ off)" value={d.cap} error={err('cap')} onChangeText={(cap) => put({ cap })} keyboardType="decimal-pad" hint="Leave empty for no limit." />
        </>}
      <Field label="Min order (₹)" value={d.min} error={err('min')} onChangeText={(min) => put({ min })} keyboardType="decimal-pad" hint="Leave empty for no minimum." />

      <Heading>Who can use it, and when</Heading>
      <Segments label="Auto-apply rule" value={d.rule} options={[{ id: 'NONE', label: 'None' }, { id: 'FIRST_ORDER', label: 'First order only' }, { id: 'AFTER', label: 'After N orders' }]} onChange={(rule) => put({ rule })} />
      {d.rule === 'AFTER' && <Field label="N (orders)" value={d.n} error={err('n')} onChangeText={(n) => put({ n })} keyboardType="number-pad" />}
      <Field label="Per-user limit" value={d.perUser} error={err('perUser')} onChangeText={(perUser) => put({ perUser })} keyboardType="number-pad" />
      <Field label="Total usage limit" value={d.total} error={err('total')} onChangeText={(total) => put({ total })} keyboardType="number-pad" hint="Leave empty for no limit." />
      <WhenField label="Valid from" value={d.from} onChange={(from) => put({ from })} empty="From now on" />
      <WhenField label="Valid until" value={d.to} error={err('to')} onChange={(to) => put({ to })} empty="No end" atEnd />

      <Card><Toggle title="Active" sub="Inactive coupons aren't applied at checkout." value={d.active} onChange={(active) => put({ active })} /></Card>
      {coupon && <Txt v="small" color="muted">{`Used ${coupon.usedCount} times so far.`}</Txt>}
      {coupon?.isActive && <Button kind="outline" icon="trash-outline" title="Deactivate" busy={busy === 'stop'} disabled={!!busy} onPress={() => void stop()} />}
    </Screen>
  );
}
