/** Razorpay of one restaurant: live keys for customers, test keys for practice. Neither replaces the other. */
import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { Heading, Line, useAct } from '@/components/platform-money';
import { Check, CopyRow, Events, newSecret, openPage, SecretField } from '@/components/platform-money/keys';
import { Badge, Button, Card, Chips, Field, Screen, Txt, useFeedback } from '@/components/ui';
import { useSecret } from '@/lib/app-lock';
import { dayClock } from '@/lib/format';
import {
  disconnectWarning, hasOwnKeys, isKeyId, ownWebhookUrl, paise, readiness, setupHeadline, TEST_CHECK, TEST_REFUND, TEST_STATUS, testPaise, testRefunds,
  type RzpSetup, type TestPayment, type TestStatus,
} from '@/lib/money-rules';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

const KEYS_PAGE = 'https://dashboard.razorpay.com/app/keys';
const HOOKS_PAGE = 'https://dashboard.razorpay.com/app/webhooks';

export default function Gateway() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [tab, setTab] = useState<'live' | 'test'>('live');
  const list = useLoad<{ restaurants: { id: string; name: string; parentId: string | null }[] }>('/api/platform/restaurants/picker');
  const me = list.data?.restaurants.find((r) => r.id === id);
  const parent = list.data?.restaurants.find((r) => r.id === me?.parentId);
  useSecret('gateway-keys');
  return (
    <Screen title="Razorpay" sub={me?.name} back load={list} top={<Chips value={tab} onChange={setTab} items={[{ id: 'live', label: 'Live keys' }, { id: 'test', label: 'Test keys' }]} />}>
      {parent && <Card tone="info"><Txt>{`This is an outlet of ${parent.name}. Without its own keys it uses the keys of ${parent.name}, and the money goes to that account. Connect it here only if it needs its own settlement.`}</Txt></Card>}
      {/* Both stay in place, so keys typed on one tab survive a look at the other. */}
      <View style={{ display: tab === 'live' ? 'flex' : 'none', gap: space.md }}><Live id={id} name={me?.name ?? ''} /></View>
      <View style={{ display: tab === 'test' ? 'flex' : 'none', gap: space.md }}><Test id={id} name={me?.name ?? ''} /></View>
    </Screen>
  );
}

function Broken({ load }: { load: { error?: { message: string }; reload: () => Promise<void> } }) {
  return load.error ? <Card tone="danger"><Txt>{load.error.message}</Txt><Button small kind="outline" title="Try again" onPress={() => void load.reload()} /></Card> : null;
}

function Live({ id, name }: { id: string; name: string }) {
  const qs = `?restaurantId=${encodeURIComponent(id)}`;
  const load = useLoad<RzpSetup>(`/api/platform/razorpay/status${qs}`);
  const { act, busy, notice } = useAct(load.reload);
  const { toast } = useFeedback();
  const [keyId, setKeyId] = useState('');
  const [keySecret, setKeySecret] = useState('');
  const [hook, setHook] = useState('');
  const [tested, setTested] = useState('');
  const [refused, setRefused] = useState<string | null>(null);
  const s = load.data;
  if (!s) return load.error ? <Broken load={load} /> : <Txt color="muted">Loading…</Txt>;

  const own = hasOwnKeys(s);
  const url = ownWebhookUrl(s, id);
  const typed = `${keyId.trim()} ${keySecret.trim()}`;
  const passed = tested !== '' && tested === typed;
  const test = keyId.trim().startsWith('rzp_test_');
  const body = (secret: string) => ({ config: { keyId: keyId.trim(), keySecret: keySecret.trim(), webhookSecret: secret } });

  const check = async () => {
    setRefused(null);
    // The test route wants every field, so the webhook secret is made here when there is none yet.
    const secret = hook.trim() || newSecret();
    if (!secret) return setRefused('Type a webhook secret first.');
    const r = await act<{ ok: boolean; error?: string }>({ id: 'check', path: `/api/admin/integrations/RAZORPAY/test${qs}`, json: body(secret) });
    if (!r) return;
    if (!r.ok) return setRefused(`Razorpay did not accept these keys. ${r.error ?? ''}`.trim());
    setHook(secret);
    setTested(typed);
    toast('Razorpay accepted the keys. They are not saved yet.');
  };
  const save = async () => {
    const r = await act({
      id: 'save', path: `/api/admin/integrations/RAZORPAY${qs}`, method: 'PUT', json: body(hook.trim()), done: 'Keys and webhook secret saved.',
      ask: { title: `Save the keys of ${name}?`, body: `${test ? 'These are test keys: no real money moves.' : 'Customers pay real money into the Razorpay account of these keys.'} Key ID ${keyId.trim()}. ${own ? 'They replace the keys that are saved now.' : ''}`.trim(), yes: 'Save and connect' },
    });
    if (r) { setKeyId(''); setKeySecret(''); setHook(''); setTested(''); }
  };
  const disconnect = () => act({
    id: 'off', path: `/api/admin/integrations/RAZORPAY${qs}`, method: 'DELETE', done: 'Razorpay disconnected.',
    ask: { title: `Disconnect Razorpay of ${name}?`, body: `${disconnectWarning(s.openPayments)} New customers cannot pay with these keys after this. If a parent brand has Razorpay connected, this restaurant starts using that account and the money goes there.`, yes: 'Disconnect', no: 'Keep it connected', danger: true },
  });

  return (
    <>
      {notice}
      <Broken load={load} />
      <Card tone={s.acceptingPayments ? 'success' : 'warning'}>
        <Txt v="heading">{setupHeadline(s)}</Txt>
        {s.mode && <Badge text={s.mode === 'live' ? 'Live: real money' : 'Test: no real money'} tone={s.mode === 'live' ? 'success' : 'warning'} />}
        <Txt>{s.owner ? `Money goes to the Razorpay account of ${s.owner.name}.` : 'Money goes to no account yet.'}</Txt>
        {s.activeGateway !== 'RAZORPAY' && <Txt>Customers do not pay through Razorpay now.</Txt>}
        {s.keyIdMasked && <Txt v="small" translate="no">{s.keyIdMasked}</Txt>}
      </Card>
      {s.lastError && <Card tone="danger"><Txt>Last problem from Razorpay:</Txt><Txt translate="no">{s.lastError}</Txt></Card>}
      {s.blockers.length > 0 && <Card><Heading>What is stopping payments</Heading>{s.blockers.map((b) => <Check key={b.code} ok={false} text={b.message} />)}{s.inherited && <Txt color="muted">{`These keys belong to ${s.owner?.name ?? 'the parent brand'}. Fix them there.`}</Txt>}</Card>}
      <Card><Heading>Ready check</Heading>{readiness(s).map((r) => <Check key={r.text} {...r} />)}<Button small kind="soft" icon="refresh" title="Check again" busy={load.refreshing} onPress={load.refresh} /></Card>

      <Card>
        <Heading>1. Keys from Razorpay</Heading>
        <Txt>Sign in to Razorpay with the account of the business that receives the money. Open Account & Settings, then API Keys, and generate a key. The Key Secret is shown only once.</Txt>
        <Button small kind="outline" icon="open" title="Open Razorpay keys" onPress={() => openPage(KEYS_PAGE)} />
        <Field label="Key ID" value={keyId} onChangeText={setKeyId} autoCapitalize="none" autoCorrect={false} autoComplete="off" placeholder={s.site === 'demo' ? 'rzp_test_...' : 'rzp_live_...'}
          error={keyId && !isKeyId(keyId) ? 'The Key ID starts with rzp_test_ or rzp_live_. Copy it again from Razorpay.' : null}
          hint={test ? (s.site === 'demo' ? 'These are test keys. No real money moves.' : 'These are test keys. Use them under Test keys. This page needs live keys.') : undefined} />
        <SecretField label="Key Secret" value={keySecret} onChange={setKeySecret} />
        {refused && <Txt color="danger" accessibilityLiveRegion="polite">{refused}</Txt>}
        <Button kind="soft" title="Test these keys" busy={busy === 'check'} disabled={!!busy || !isKeyId(keyId) || !keySecret.trim()} onPress={() => void check()} />
        {passed && <Check ok text="Razorpay accepted the keys. They are not saved yet, so stay on this screen until step 3 is done." />}
      </Card>

      <Card>
        <Heading>2. Webhook in Razorpay</Heading>
        <Txt>A webhook is how Razorpay tells us that a payment or refund went through. In Razorpay open Account & Settings, Webhooks, Add New Webhook, in the same mode as the keys.</Txt>
        <Button small kind="outline" icon="open" title="Open Razorpay webhooks" onPress={() => openPage(HOOKS_PAGE)} />
        {url ? <CopyRow label="Webhook URL" value={url} /> : <Txt color="danger">The webhook address is not available yet. Press Check again.</Txt>}
        <SecretField label="Webhook secret" value={hook} onChange={setHook} hint={own && s.webhookSecretSet ? 'One is saved already. A new one replaces it, so change it in Razorpay too.' : 'Use the same secret here and in Razorpay.'} />
        {hook ? <CopyRowHidden value={hook} /> : newSecretButton(setHook)}
        <Events events={s.webhookEvents} />
      </Card>

      <Card>
        <Heading>3. Save and connect</Heading>
        <Txt>Razorpay must also approve the website your customers pay on. Check it in Razorpay under Account & Settings, Business website details.</Txt>
        {url && <CopyRow label="Website to register" value={new URL(url).origin} />}
        <Button title="Save and connect" busy={busy === 'save'} disabled={!!busy || !passed || !hook.trim()} onPress={() => void save()} />
        {!passed && <Txt v="small" color="muted">Test the keys in step 1 first.</Txt>}
      </Card>
      {(own || (s.connection === 'FAILED' && !s.inherited)) && <Button kind="outline" title="Disconnect Razorpay" busy={busy === 'off'} disabled={!!busy} onPress={() => void disconnect()} />}
    </>
  );
}

const newSecretButton = (set: (v: string) => void) => <Button small kind="soft" title="Make a strong secret" onPress={() => set(newSecret() ?? '')} />;
/** Copies the secret without writing it on the screen. */
function CopyRowHidden({ value }: { value: string }) {
  const { toast } = useFeedback();
  return <Button small kind="soft" icon="copy" title="Copy the webhook secret" onPress={() => void Clipboard.setStringAsync(value).then(() => toast('Copied'))} />;
}

function Test({ id, name }: { id: string; name: string }) {
  const qs = `?restaurantId=${encodeURIComponent(id)}`;
  const url = `/api/admin/razorpay/test${qs}`;
  const load = useLoad<TestStatus>(url);
  const { act, busy, notice } = useAct(load.reload);
  const { toast } = useFeedback();
  const [editing, setEditing] = useState(false);
  const [keyId, setKeyId] = useState('');
  const [keySecret, setKeySecret] = useState('');
  /** Known only until this screen is left: the server never sends it back. */
  const [hook, setHook] = useState('');
  const [amount, setAmount] = useState('10');
  const s = load.data;
  if (!s) return load.error ? <Broken load={load} /> : <Txt color="muted">Loading…</Txt>;
  const sum = testPaise(amount);
  const pay = (p?: string) => `/api/admin/razorpay/test/payments${p ? `/${p}` : ''}${qs}`;

  const save = async () => {
    const secret = hook.trim() || newSecret();
    if (!secret) return;
    const r = await act({ id: 'save', path: url, method: 'PUT', json: { keyId: keyId.trim(), keySecret: keySecret.trim(), webhookSecret: secret }, done: 'Test keys saved. Now add the webhook in Razorpay.' });
    if (r) { setHook(secret); setKeyId(''); setKeySecret(''); setEditing(false); }
  };
  const remove = async () => {
    const r = await act({ id: 'remove', path: url, method: 'DELETE', done: 'Test keys removed.', ask: { title: `Remove the test keys of ${name}?`, body: 'In test mode this restaurant can then be paid only with cash on delivery. The live keys are not touched.', yes: 'Remove', danger: true } });
    if (r) setHook('');
  };
  const refund = async (p: TestPayment, n: number) => {
    const r = await act<TestPayment>({
      id: `${p.id}${n}`, path: pay(p.id), json: { action: 'refund', amountPaise: n },
      ask: { title: `Refund ${paise(n)}?`, body: `A test refund of the test payment of ${paise(p.amountPaise)}. No real money moves.`, yes: `Refund ${paise(n)}` },
    });
    if (r) toast(TEST_REFUND[r.refundStatus ?? 'PENDING'] ?? 'Refund sent, waiting for Razorpay', r.refundStatus === 'FAILED' ? 'danger' : 'success');
  };
  const check = async (p: TestPayment) => {
    const r = await act<TestPayment>({ id: p.id, path: pay(p.id), json: { action: 'check' } });
    if (r) toast(TEST_STATUS[r.status]?.[0] ?? r.status, 'info');
  };

  return (
    <>
      {notice}
      <Broken load={load} />
      <Card>
        <Heading>{s.checks.every((c) => c.ok) ? 'Test mode: everything works' : 'Try Razorpay with pretend money'}</Heading>
        <Txt color="muted">Test payments never create an order, so they cannot reach the kitchen, sales or payouts. The live keys are not touched.</Txt>
        {s.checks.map((c) => <Check key={c.id} ok={c.ok} text={TEST_CHECK[c.id] ?? c.id} />)}
      </Card>
      <Card>
        <Heading>1. Test keys</Heading>
        {!s.keyIdMasked || editing ? (
          <>
            <Txt>Switch Razorpay to Test Mode, open Account & Settings, API Keys, and generate a key. No approval of the business is needed.</Txt>
            <Button small kind="outline" icon="open" title="Open Razorpay keys" onPress={() => openPage(KEYS_PAGE)} />
            <Field label="Test Key ID" value={keyId} onChangeText={setKeyId} autoCapitalize="none" autoCorrect={false} autoComplete="off" placeholder="rzp_test_..." error={keyId && !keyId.trim().startsWith('rzp_test_') ? 'A test key starts with rzp_test_.' : null} />
            <SecretField label="Test Key Secret" value={keySecret} onChange={setKeySecret} />
            {!newSecret() && <SecretField label="Webhook secret" value={hook} onChange={setHook} />}
            <Button title="Check and save" busy={busy === 'save'} disabled={!!busy || !isKeyId(keyId) || !keyId.trim().startsWith('rzp_test_') || !keySecret.trim()} onPress={() => void save()} />
            {editing && <Button kind="outline" title="Cancel" onPress={() => { setEditing(false); setKeyId(''); setKeySecret(''); }} />}
          </>
        ) : (
          <>
            <Line label="Saved" value={s.keyIdMasked} raw />
            <Button kind="soft" title="Change keys or webhook secret" disabled={!!busy} onPress={() => { setHook(''); setEditing(true); }} />
            <Button kind="outline" title="Remove test keys" busy={busy === 'remove'} disabled={!!busy} onPress={() => void remove()} />
          </>
        )}
      </Card>
      {s.keyIdMasked && (
        <>
          <Card>
            <Heading>2. Webhook</Heading>
            <Txt>Still in Test Mode of Razorpay, open Account & Settings, Webhooks, Add New Webhook. It is separate from the live webhook. If Razorpay asks for a code in Test Mode, enter 754081.</Txt>
            <CopyRow label="Test webhook URL" value={s.webhookUrl} />
            {hook ? <><Txt>The secret can be copied until you leave this screen.</Txt><CopyRowHidden value={hook} /></> : <Txt color="muted">The secret is saved and no longer shown. Lost it? Save the test keys again to get a new one.</Txt>}
            <Events events={s.webhookEvents} />
          </Card>
          <Card>
            <Heading>3. Pay and refund</Heading>
            <Txt>{'UPI ID that works: success@razorpay. UPI ID that fails: failure@razorpay. UPI apps and QR codes work only in live mode.'}</Txt>
            <Field label="Amount in rupees" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" error={sum === null ? 'Enter an amount from ₹1 to ₹10,000.' : null} />
            <Button title="Create a test payment link" busy={busy === 'link'} disabled={!!busy || sum === null} onPress={() => void act({ id: 'link', path: pay(), json: { kind: 'LINK', amountPaise: sum }, done: 'Link created. Open it below, pay, then press Check again.' })} />
          </Card>
          {s.payments.map((p) => (
            <Card key={p.id}>
              <Line label={p.kind === 'LINK' ? 'Payment link' : 'Checkout'} value={paise(p.amountPaise)} strong />
              <Badge text={TEST_STATUS[p.status]?.[0] ?? p.status} tone={TEST_STATUS[p.status]?.[1]} />
              <Txt v="small" color="muted">{dayClock(p.createdAt)}</Txt>
              {p.refundStatus && <Txt>{TEST_REFUND[p.refundStatus] ?? p.refundStatus}</Txt>}
              {p.refundedPaise > 0 && <Line label="Refunded" value={paise(p.refundedPaise)} />}
              {p.gatewayPaymentId && <Txt v="small" translate="no" selectable>{p.gatewayPaymentId}</Txt>}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {p.linkUrl && p.status !== 'PAID' && <Button small kind="outline" icon="open" title="Open link" onPress={() => openPage(p.linkUrl!)} />}
                <Button small kind="soft" icon="refresh" title="Check again" busy={busy === p.id} disabled={!!busy} onPress={() => void check(p)} />
                {testRefunds(p).map((n, i) => <Button key={i} small kind="outline" title={`Refund ${paise(n)}`} busy={busy === `${p.id}${n}`} disabled={!!busy} onPress={() => void refund(p, n)} />)}
              </View>
            </Card>
          ))}
        </>
      )}
    </>
  );
}
