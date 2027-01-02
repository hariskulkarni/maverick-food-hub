/** Razorpay Test Mode: practise with pretend money. Nothing here makes an order. */
import { useState } from 'react';
import { View } from 'react-native';
import { Note } from '@/components/menu/parts';
import { Fact, saidBy } from '@/components/riders/parts';
import { Badge, Button, Card, Field, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { dayClock } from '@/lib/format';
import { rupees, TEST_CHECK, TEST_PAYMENT, TEST_REFUND, toPaise, type TestPayment, type TestStatus } from '@/lib/money';
import { space } from '@/lib/theme';
import { Events, Ready } from './live-setup';
import { canMakeSecret, CopyRow, newSecret, openPage, SecretField } from './parts';

const URL = '/api/admin/razorpay/test';

export function TestSetup({ s, reload, onLive }: { s: TestStatus; reload: () => Promise<void>; onLive?: () => void }) {
  const { ask, toast } = useFeedback();
  const [editing, setEditing] = useState(false);
  const [keyId, setKeyId] = useState('');
  const [keySecret, setKeySecret] = useState('');
  const [hook, setHook] = useState('');
  /** Shown until this page is left: the server never sends it back. */
  const [saved, setSaved] = useState('');
  const [amount, setAmount] = useState('10');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const done = s.checks.every((x) => x.ok);

  async function run(what: string, work: () => Promise<string>) {
    if (busy) return;
    setBusy(what);
    setError(null);
    try { toast(await work()); } catch (e) { setError(saidBy(e)); } finally { await reload(); setBusy(null); }
  }
  const save = () => {
    const secret = hook.trim() || newSecret() || '';
    if (secret.length < 16) { setError('The webhook secret needs at least 16 characters.'); return; }
    void run('save', async () => {
      await api(URL, { method: 'PUT', json: { keyId: keyId.trim(), keySecret: keySecret.trim(), webhookSecret: secret }, timeoutMs: 60_000 });
      setSaved(secret); setKeyId(''); setKeySecret(''); setHook(''); setEditing(false);
      return 'Test keys saved. Now add the webhook in Razorpay.';
    });
  };
  const remove = async () => {
    if ((await ask({ title: 'Remove the test keys?', body: 'Your live keys are not touched.', yes: 'Remove test keys', danger: true })) === null) return;
    void run('remove', async () => { await api(URL, { method: 'DELETE' }); setSaved(''); return 'Test keys removed.'; });
  };
  const link = () => {
    const amountPaise = toPaise(amount);
    if (!amountPaise) { setError('Enter an amount from ₹1 to ₹10,000.'); return; }
    void run('LINK', async () => { await api(`${URL}/payments`, { json: { kind: 'LINK', amountPaise }, timeoutMs: 60_000 }); return 'Payment link created. Open it from the list below, pay, then press Check again.'; });
  };
  const act = (p: TestPayment, json: { action: 'check' } | { action: 'refund'; amountPaise: number }) => void run(p.id, async () => {
    const after = await api<TestPayment>(`${URL}/payments/${p.id}`, { json, timeoutMs: 60_000 });
    return json.action === 'check' ? TEST_PAYMENT[after.status][0] : TEST_REFUND[after.refundStatus ?? 'PENDING'];
  });

  return (
    <View style={{ gap: space.md }}>
      <Card>
        <Txt v="heading">{done ? 'Test Mode: everything works' : 'Try Razorpay with pretend money'}</Txt>
        <Txt v="small" color="muted">No real money. Test payments never create an order, so they cannot reach your kitchen, sales or payouts. Your live keys are not touched.</Txt>
        {s.checks.map((x) => <Ready key={x.id} ok={x.ok} text={TEST_CHECK[x.id] ?? x.id} />)}
        {done && onLive && <Button title="Continue to Live Mode" onPress={onLive} />}
      </Card>
      {error && <Note tone="danger">{error}</Note>}
      <Card>
        <Txt v="heading">1. Test keys</Txt>
        {!s.keyIdMasked || editing ? (
          <>
            <Txt>In the Razorpay Dashboard switch to Test Mode, then open Account & Settings, API Keys and generate a key. No business approval is needed for this.</Txt>
            <Button kind="outline" icon="open-outline" title="Open Razorpay keys" onPress={() => openPage('https://dashboard.razorpay.com/app/keys')} />
            <Field label="Test Key ID" value={keyId} onChangeText={setKeyId} placeholder="rzp_test_..." autoCapitalize="none" autoCorrect={false} autoComplete="off" />
            <SecretField label="Test Key Secret" value={keySecret} onChangeText={setKeySecret} />
            {!canMakeSecret && <SecretField label="Webhook secret, at least 16 characters" value={hook} onChangeText={setHook} />}
            <Button title="Check and save" busy={busy === 'save'} disabled={!!busy || !keyId.trim() || !keySecret.trim()} onPress={save} />
            {editing && <Button kind="plain" title="Cancel" onPress={() => { setEditing(false); setKeyId(''); setKeySecret(''); setHook(''); }} />}
          </>
        ) : (
          <>
            <Fact label="Saved" raw>{s.keyIdMasked}</Fact>
            <Button kind="outline" title="Change keys or webhook secret" disabled={!!busy} onPress={() => { setSaved(''); setEditing(true); }} />
            <Button kind="outline" title="Remove test keys" busy={busy === 'remove'} disabled={!!busy} onPress={() => void remove()} />
          </>
        )}
      </Card>
      {s.keyIdMasked && (
        <>
          <Card>
            <Txt v="heading">2. Webhook</Txt>
            <Txt>Still in Razorpay Test Mode, open Account & Settings, Webhooks, Add New Webhook. Test Mode has its own webhook, separate from the live one. If Razorpay asks for a code in Test Mode, enter 754081.</Txt>
            <CopyRow label="Test webhook URL" value={s.webhookUrl} />
            {saved ? <CopyRow label="Test webhook secret" value={saved} /> : null}
            <Txt v="small" color="muted">{saved ? 'This secret is shown until you leave this page.' : 'The secret is saved and no longer shown. Lost it? Save your test keys again to get a new one.'}</Txt>
            <Events list={s.webhookEvents} />
          </Card>
          <Card>
            <Txt v="heading">3. Pay and refund</Txt>
            <Txt v="small">Any future date and any CVV work. The OTP is 1234.</Txt>
            <CopyRow label="Card that works" value="4100 2800 0000 1007" />
            <CopyRow label="Card that is declined" value="4100 2800 0006 0003" />
            <CopyRow label="UPI ID that works" value="success@razorpay" />
            <CopyRow label="UPI ID that fails" value="failure@razorpay" />
            <Field label="Amount (₹)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
            <Button title="Create a payment link" busy={busy === 'LINK'} disabled={!!busy} onPress={link} />
            <Txt v="small" color="muted">The checkout window of Razorpay can be tried on the staff website only, so that one check stays open here.</Txt>
          </Card>
          {s.payments.map((p) => {
            const left = p.amountPaise - p.refundedPaise;
            const half = Math.floor(p.amountPaise / 2);
            return (
              <Card key={p.id}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
                  <Txt v="heading" num>{rupees(p.amountPaise)}</Txt>
                  <Badge text={TEST_PAYMENT[p.status][0]} tone={TEST_PAYMENT[p.status][1]} />
                </View>
                <Txt v="small" color="muted">{p.kind === 'LINK' ? 'Payment link' : 'Checkout'}</Txt>
                <Txt v="small" color="muted">{dayClock(p.createdAt)}</Txt>
                {p.refundStatus && <Txt>{TEST_REFUND[p.refundStatus]}</Txt>}
                {p.refundedPaise > 0 && <Fact label="Refunded">{rupees(p.refundedPaise)}</Fact>}
                {p.gatewayPaymentId && <CopyRow label="Payment ID" value={p.gatewayPaymentId} />}
                {p.linkUrl && p.status !== 'PAID' && <Button icon="open-outline" title="Open link" onPress={() => openPage(p.linkUrl!)} />}
                <Button kind="outline" icon="refresh" title="Check again" busy={busy === p.id} disabled={!!busy} onPress={() => act(p, { action: 'check' })} />
                {p.status === 'PAID' && p.refundedPaise === 0 && half >= 100 && <Button kind="outline" title={`Refund ${rupees(half)}`} disabled={!!busy} onPress={() => act(p, { action: 'refund', amountPaise: half })} />}
                {p.status === 'PAID' && left >= 100 && <Button kind="outline" title={`Refund ${rupees(left)}`} disabled={!!busy} onPress={() => act(p, { action: 'refund', amountPaise: left })} />}
              </Card>
            );
          })}
        </>
      )}
    </View>
  );
}
