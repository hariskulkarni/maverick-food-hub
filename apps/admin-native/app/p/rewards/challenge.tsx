import { useLocalSearchParams, useRouter } from 'expo-router';
import { pauseQuestion } from '@/components/coupons/challenges';
import { Heading, useForm, useRun } from '@/components/coupons/parts';
import { Note, Pick, Segments } from '@/components/menu/parts';
import { WhenField } from '@/components/offers/when-field';
import { Button, Card, Empty, Field, Screen, Toggle, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { num } from '@/lib/coupons';
import { challengeBody, challengeDraft, challengeErrors, costText, REWARDS, TYPES, WINDOWS, type Challenge, type Challenges } from '@/lib/coupons-rewards';
import { useLoad } from '@/lib/use-load';

export default function EditChallenge() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const load = useLoad<Challenges>(id ? '/api/app/admin/rewards/challenges' : null);
  const challenge = load.data?.challenges.find((x) => x.id === id);
  if (id && !challenge) return <Screen title="Challenge" back load={load}><Empty icon="trophy-outline" title="This challenge no longer exists" /></Screen>;
  return <Form key={id ?? 'new'} challenge={challenge} />;
}

function Form({ challenge: c }: { challenge?: Challenge }) {
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const { busy, run } = useRun();
  const { d, put, err, ok, dirty, leave } = useForm(challengeDraft(c), challengeErrors);
  const path = `/api/admin/challenges${c ? `/${c.id}` : ''}`;
  const end = (said: string) => { toast(said); leave(() => router.back()); };
  const save = () => ok() && run('save', async () => { await api(path, { method: c ? 'PATCH' : 'POST', json: challengeBody(d) }); end(c ? 'Challenge saved' : 'Challenge created'); }, !c);
  async function pause() {
    if ((await ask(pauseQuestion(c!.name))) === null) return;
    await run('pause', async () => { await api(path, { method: 'DELETE' }); end('Challenge paused'); });
  }

  return (
    <Screen title={c ? 'Edit challenge' : 'New challenge'} back footer={<Button title={c ? 'Save changes' : 'Create challenge'} busy={busy === 'save'} disabled={!!busy || (!!c && !dirty)} onPress={() => void save()} />}>
      <Field label="Challenge name" value={d.name} error={err('name')} onChangeText={(name) => put({ name })} maxLength={200} hint="e.g. First 5 Orders Reward" />
      <Field label="Description" value={d.description} onChangeText={(description) => put({ description })} maxLength={2000} multiline hint="Customers read this: what they have to do, and what they get." />
      <Card><Toggle title="Challenge is active" sub="Turn off to pause the challenge. Its settings and customer progress are kept." value={d.active} onChange={(active) => put({ active })} /></Card>

      <Heading>What the customer does</Heading>
      <Pick label="Challenge type" value={d.type} options={TYPES} onChange={(type) => put({ type })} />
      <Txt v="small" color="muted">{TYPES.find((t) => t.id === d.type)!.sub}</Txt>
      <Field label={TYPES.find((t) => t.id === d.type)!.target} value={d.target} error={err('target')} onChangeText={(target) => put({ target })} keyboardType="number-pad" />
      <Field label="Minimum order value (₹, optional)" value={d.min} error={err('min')} onChangeText={(min) => put({ min })} keyboardType="decimal-pad" hint="Smaller orders do not count. Leave empty for no minimum." />

      <Heading>When it runs</Heading>
      <Segments label="Window" value={d.window} options={WINDOWS} onChange={(window) => put({ window })} />
      <Txt v="small" color="muted">{WINDOWS.find((w) => w.id === d.window)!.sub}</Txt>
      <WhenField label="Valid from" value={d.from} error={err('from')} onChange={(from) => put({ from })} empty="Choose a start" />
      <WhenField label={d.window === 'CUSTOM' ? 'Valid until (required)' : 'Valid until (optional)'} value={d.to} error={err('to')} onChange={(to) => put({ to })} empty="No end" atEnd />

      <Heading>Reward</Heading>
      <Segments label="Reward type" value={d.reward} options={REWARDS} onChange={(reward) => put({ reward })} />
      <Txt v="small" color="muted">{REWARDS.find((r) => r.id === d.reward)!.sub}</Txt>
      {d.reward !== 'FREE_DELIVERY' && <Field label={d.reward === 'PERCENT_OFF' ? 'Percent off (%)' : 'Flat off (₹)'} value={d.value} error={err('value')} onChangeText={(value) => put({ value })} keyboardType="decimal-pad" />}
      {d.reward === 'PERCENT_OFF' && <Field label="Max discount (₹)" value={d.cap} error={err('cap')} onChangeText={(cap) => put({ cap })} keyboardType="decimal-pad" hint="The most one reward takes off a big order. Leave empty for no limit." />}
      <Field label="Reward validity (days)" value={d.days} error={err('days')} onChangeText={(days) => put({ days })} keyboardType="number-pad" hint="1 to 365 days, counted from the day the customer finishes." />
      <Card tone="info">
        <Txt v="strong">What it can cost</Txt>
        <Txt>{costText(d)}</Txt>
        {num(d.total) > 0 && <Txt v="small">{`Never more than ${num(d.total)} rewards in all.`}</Txt>}
      </Card>

      <Heading>Fraud prevention</Heading>
      <Field label="Per-customer reward limit" value={d.perCustomer} error={err('perCustomer')} onChangeText={(perCustomer) => put({ perCustomer })} keyboardType="number-pad" hint="How many times the same customer can earn this reward." />
      <Field label="Total rewards cap (optional)" value={d.total} error={err('total')} onChangeText={(total) => put({ total })} keyboardType="number-pad" hint="For all customers together. Leave empty for no limit." />
      <Card><Toggle title="Phone-verified customers only" sub="Orders of customers without a verified phone number do not count. Strongly recommended." value={d.verified} onChange={(verified) => put({ verified })} /></Card>
      {!d.verified && <Note tone="danger">Without phone verification one person can open many accounts to collect rewards. Turn it off only for a closed test.</Note>}
      <Field label="Priority (higher surfaces first)" value={d.priority} error={err('priority')} onChangeText={(priority) => put({ priority })} keyboardType="numeric" />

      {c?.isActive && <Button kind="outline" icon="pause" title="Pause" busy={busy === 'pause'} disabled={!!busy} onPress={() => void pause()} />}
      <Txt v="small" color="muted">Every change is written to the audit log with your account.</Txt>
    </Screen>
  );
}
