/** Razorpay Live Mode in six steps, with the order and the words of the website's setup page. */
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Note } from '@/components/menu/parts';
import { Fact, saidBy } from '@/components/riders/parts';
import { Badge, Button, Card, Field, Tap, Txt, useFeedback } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { dayClock } from '@/lib/format';
import { BLOCKER_STEP, firstOpenStep, gatewayText, hasOwnKeys, isKeyId, openPaymentsText, ownWebhookUrl, readiness, setupHeadline, STEP_STATE, STEPS, stepStates, type SetupStatus, type StepId } from '@/lib/money';
import { useSession } from '@/lib/session';
import { space, TOUCH, useTheme } from '@/lib/theme';
import { canMakeSecret, CopyRow, newSecret, openPage, SecretField, Steps, useSure } from './parts';

const PROVIDER = '/api/admin/integrations/RAZORPAY';
export interface Keys { keyId: string; keySecret: string; webhookSecret: string; /** Keys that passed the test, to notice a later change. */ tested: string }
export const NO_KEYS: Keys = { keyId: '', keySecret: '', webhookSecret: '', tested: '' };

export function LiveSetup({ s, restaurantId, keys: k, setKeys, reload }: { s: SetupStatus; restaurantId: string; keys: Keys; setKeys: (k: Keys) => void; reload: () => Promise<void> }) {
  const { c } = useTheme();
  const sure = useSure();
  const name = useSession().me?.restaurants.find((x) => x.id === restaurantId)?.name ?? '';
  /** Names the restaurant, so the server refuses when another one is open by now. */
  const SAVE = `${PROVIDER}?restaurantId=${encodeURIComponent(restaurantId)}`;
  const { toast } = useFeedback();
  const [open, setOpen] = useState<StepId | null>(() => firstOpenStep(s));
  const [busy, setBusy] = useState<'test' | 'save' | 'off' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const own = hasOwnKeys(s);
  const states = stepStates(s);
  const url = ownWebhookUrl(s, restaurantId);
  const typed = `${k.keyId.trim()} ${k.keySecret.trim()}`;
  const passed = k.tested !== '' && k.tested === typed;
  const go = (id: StepId | null) => { setError(null); setOpen(id); };

  /** The test saves nothing: Razorpay and Flavrly need the same webhook secret first. */
  async function submit(action: 'test' | 'save') {
    if (busy) return;
    if (!isKeyId(k.keyId)) return setError('The Key ID should start with rzp_test_ or rzp_live_. Copy it again from Razorpay.');
    if (!k.keySecret.trim()) return setError('Paste the Key Secret as well.');
    const secret = k.webhookSecret.trim() || (action === 'test' ? newSecret() : null);
    if (!secret) return setError('Enter the webhook secret you use in Razorpay.');
    setError(null);
    if (action === 'save' && (await sure('Confirm new payment keys', { title: `Save these Razorpay keys for ${name}?`, body: `Key ID ${k.keyId.trim()}. From now on the money of new online orders goes to the Razorpay account of these keys.`, yes: 'Save and connect' })) === null) return;
    setBusy(action);
    const json = { config: { keyId: k.keyId.trim(), keySecret: k.keySecret.trim(), webhookSecret: secret } };
    try {
      if (action === 'test') {
        const r = await api<{ ok: boolean; error?: string }>(`${PROVIDER}/test`, { json, timeoutMs: 60_000 });
        if (!r.ok) { setError(`Razorpay did not accept these keys. ${r.error ?? ''}`); return; }
        setKeys({ ...k, webhookSecret: secret, tested: typed });
        toast('Razorpay accepted your keys. They are saved in step 4.');
        go('webhook');
      } else {
        await api(SAVE, { method: 'PUT', json, timeoutMs: 60_000 });
        setKeys(NO_KEYS);
        toast('Razorpay keys and webhook secret saved.');
        await reload();
        go('website');
      }
    } catch (e) {
      setError(saidBy(e));
      if (action === 'save' && e instanceof ApiError && (e.offline || e.status >= 500)) { setError('We could not confirm this. Check above whether Razorpay is connected before you try again.'); await reload(); }
    } finally { setBusy(null); }
  }

  async function disconnect() {
    if (busy) return;
    if ((await sure('Confirm disconnecting Razorpay', { title: `Disconnect Razorpay of ${name}?`, body: `${openPaymentsText(s.openPayments)} New customers cannot pay with these keys after this. If a parent brand has Razorpay connected, this restaurant starts using that account and the money goes there.`, yes: 'Disconnect', no: 'Keep it connected', danger: true })) === null) return;
    setBusy('off');
    try { await api(SAVE, { method: 'DELETE' }); toast('Razorpay disconnected.'); go('keys'); } catch (e) { toast(saidBy(e), 'danger'); } finally { await reload(); setBusy(null); }
  }

  const keyFields = (
    <>
      <Field label="Key ID" value={k.keyId} onChangeText={(keyId) => setKeys({ ...k, keyId })} placeholder={s.site === 'demo' ? 'rzp_test_...' : 'rzp_live_...'} autoCapitalize="none" autoCorrect={false} autoComplete="off" />
      {k.keyId.trim().startsWith('rzp_test_') && <Txt v="small" color="muted">{s.site === 'demo' ? 'These are test keys. No real money moves.' : 'These are test keys. Use them in Test Mode. This page needs live keys.'}</Txt>}
      <SecretField label="Key Secret" value={k.keySecret} onChangeText={(keySecret) => setKeys({ ...k, keySecret })} />
    </>
  );
  const wrong = error && <Txt color="danger" accessibilityLiveRegion="polite">{error}</Txt>;
  const testMode = (k.keyId ? k.keyId.trim().startsWith('rzp_test_') : s.mode === 'test');

  const panel: Record<StepId, ReactNode> = {
    keys: (
      <>
        <Steps items={['Sign in to Razorpay with the account that belongs to the business receiving the money.', 'Open Account & Settings, then API Keys.', 'Generate a key. Razorpay shows the Key Secret only once, so keep that page open until step 4 is done.']} />
        <Txt v="small" color="muted">{s.site === 'demo' ? 'This demo site takes test keys only: switch the Razorpay Dashboard to Test Mode.' : 'Live keys appear only after Razorpay has approved your business. Until then, practise in Test Mode.'}</Txt>
        <Button kind="outline" icon="open-outline" title="Open Razorpay keys" onPress={() => openPage('https://dashboard.razorpay.com/app/keys')} />
        <Button title="I have my keys" onPress={() => go('test')} />
      </>
    ),
    test: (
      <>
        {own && <><Fact label="Connected with key" raw>{s.keyIdMasked ?? '—'}</Fact><Txt v="small">Fill this in only to change keys. The change is saved in step 4.</Txt></>}
        {keyFields}
        {!canMakeSecret && <SecretField label="Webhook secret" value={k.webhookSecret} onChangeText={(webhookSecret) => setKeys({ ...k, webhookSecret })} />}
        <Txt v="small" color="muted">We test your keys with Razorpay now and save them in step 4, encrypted. Keep this page open until then, or you will need to paste them again. Once saved, we never show the secret again.</Txt>
        {wrong}
        <Button title="Test these keys" busy={busy === 'test'} disabled={!!busy} onPress={() => void submit('test')} />
      </>
    ),
    webhook: (
      <>
        {passed && <Note tone="info">Razorpay accepted your keys. They are not saved yet, so keep this page open until step 4 is done.</Note>}
        <Txt>A webhook is how Razorpay tells us that a payment or refund went through. In Razorpay open Account & Settings, Webhooks, Add New Webhook and fill in these three things.</Txt>
        {(!!k.keyId || (own && !!s.mode)) && <Txt v="strong">{testMode ? 'Switch the Razorpay Dashboard to Test Mode first, to match your keys.' : 'Switch the Razorpay Dashboard to Live Mode first, to match your keys.'}</Txt>}
        {url ? <CopyRow label="Webhook URL" value={url} /> : <Txt color="danger">The webhook address is not available yet. Pull down to check again.</Txt>}
        <Txt v="small" color="muted">You choose the secret. Use the same one in Razorpay and here.</Txt>
        {own && s.webhookSecretSet && <Txt v="small" color="muted">You already saved one. A new one replaces it, so change it in Razorpay too, or enter the old one in step 4.</Txt>}
        {k.webhookSecret ? <CopyRow label="Webhook secret" value={k.webhookSecret} />
          : canMakeSecret && <Button kind="outline" title="Create a strong secret for me" onPress={() => setKeys({ ...k, webhookSecret: newSecret() ?? '' })} />}
        <Events list={s.webhookEvents} />
        <Button kind="outline" icon="open-outline" title="Open Razorpay webhooks" onPress={() => openPage('https://dashboard.razorpay.com/app/webhooks')} />
        <Button title="I added the webhook" onPress={() => go('secret')} />
      </>
    ),
    secret: (
      <>
        <Txt>{own && s.webhookSecretSet ? 'A secret is saved. Fill this in only to change it.' : 'Online payments stay off until this is saved, because without it we cannot tell a real Razorpay message from a fake one.'}</Txt>
        <SecretField label="Webhook secret" value={k.webhookSecret} onChangeText={(webhookSecret) => setKeys({ ...k, webhookSecret })} />
        {!passed && <><Txt v="small" color="muted">We do not keep keys on screen, so paste them once more to save this.</Txt>{keyFields}</>}
        {wrong}
        <Button title="Save and connect" busy={busy === 'save'} disabled={!!busy} onPress={() => void submit('save')} />
      </>
    ),
    website: (
      <>
        <Txt>Razorpay must approve the website your customers pay on. We cannot see this from here, so check it in Razorpay under Account & Settings, Business website details.</Txt>
        {url && <CopyRow label="Website to register" value={url.split('/').slice(0, 3).join('/')} />}
        <Steps items={['Give links to the Terms, Privacy, Refund and Contact pages of that website.', 'Keep your FSSAI certificate, PAN and bank details ready.', 'Razorpay may ask for a sample invoice and a test customer login.']} />
        {own && s.mode === 'test' && s.site === 'live' && <Note>You are using test keys. After approval, create live keys and repeat steps 2 to 4 in Live Mode.</Note>}
        <Button title="Continue to the ready check" onPress={() => go('ready')} />
      </>
    ),
    ready: (
      <>
        {readiness(s).map((r) => <Ready key={r.text} {...r} />)}
        <Txt v="small" color="muted">Once everything is ready, place one small order yourself, pay it, refund it, and follow that payment to your bank statement.</Txt>
        <Button kind="outline" icon="refresh" title="Check again" onPress={() => void reload()} />
      </>
    ),
  };

  return (
    <View style={{ gap: space.md }}>
      <Card>
        <Txt v="heading" accessibilityLiveRegion="polite">{setupHeadline(s)}</Txt>
        <Fact label="Mode">{s.mode ? <Badge text={s.mode === 'live' ? 'Live: real money' : 'Test: no real money'} tone={s.mode === 'live' ? 'success' : 'warning'} /> : 'Not set'}</Fact>
        <Fact label="Money goes to" raw={!!s.owner}>{s.owner?.name ?? 'No account yet'}</Fact>
        <Fact label="Customers pay through">{gatewayText(s)}</Fact>
        <Fact label="Last message from Razorpay">{s.lastWebhookAt ? dayClock(s.lastWebhookAt) : 'None yet'}</Fact>
        {s.inherited && <Txt v="small" color="muted">This restaurant uses the connection of its parent brand. Follow the steps below only if it should receive money in its own account.</Txt>}
        {s.lastError && <><Txt v="small" color="danger">Last problem from Razorpay:</Txt><Txt v="small" color="danger">{s.lastError}</Txt></>}
      </Card>
      {s.blockers.length > 0 && (
        <Card tone="warning">
          <Txt v="heading">What is stopping payments</Txt>
          {s.blockers.map((b) => {
            const step = BLOCKER_STEP[b.code];
            return (
              <View key={b.code} style={{ gap: space.sm }}>
                <Txt>{b.message}</Txt>
                {!step ? <Txt v="small" color="muted">{b.code === 'PHONEPE_ACTIVE' ? 'Payment gateways are changed in Settings, Integrations.' : 'Contact Flavrly support'}</Txt>
                  // The keys of the parent brand cannot be fixed from this restaurant.
                  : s.inherited ? <Txt v="small" color="muted">{`Ask ${s.owner?.name ?? 'the parent brand'} to fix this`}</Txt>
                  : <Button kind="outline" title={`Fix in step ${STEPS.findIndex((x) => x.id === step) + 1}`} onPress={() => go(step)} />}
              </View>
            );
          })}
        </Card>
      )}
      {STEPS.map(({ id, title }, i) => {
        const on = open === id;
        const state = id === 'test' && passed ? 'Passed, not saved yet' : STEP_STATE[states[id]];
        return (
          <Card key={id}>
            <Tap feel="select" accessibilityState={{ expanded: on }} accessibilityLabel={`${i + 1}. ${title}, ${state}`} onPress={() => go(on ? null : id)} style={{ minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              {states[id] === 'done' ? <Ionicons name="checkmark-circle" size={24} color={c.success} /> : <Txt v="heading" num style={{ width: 24, textAlign: 'center' }}>{String(i + 1)}</Txt>}
              <View style={{ flex: 1 }}><Txt v="strong">{title}</Txt><Txt v="small" color="muted">{state}</Txt></View>
              <Ionicons name={on ? 'chevron-up' : 'chevron-down'} size={18} color={c.muted} />
            </Tap>
            {on && panel[id]}
          </Card>
        );
      })}
      {(own || (s.connection === 'FAILED' && !s.inherited)) && <Button kind="outline" icon="unlink-outline" title="Disconnect Razorpay" busy={busy === 'off'} disabled={!!busy} onPress={() => void disconnect()} />}
    </View>
  );
}

export const Ready = ({ ok, text }: { ok: boolean; text: string }) => (
  <View accessible accessibilityLabel={`${ok ? 'OK' : 'Not yet'}: ${text}`} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
    <Badge text={ok ? 'OK' : 'Not yet'} tone={ok ? 'success' : 'warning'} icon={ok ? 'checkmark' : 'time-outline'} />
    <Txt style={{ flex: 1 }}>{text}</Txt>
  </View>
);
export const Events = ({ list }: { list: string[] }) => (
  <>
    <Txt v="strong">{`Active events: tick these ${list.length}`}</Txt>
    <View>{list.map((e) => <Txt key={e} v="small" selectable translate="no">{e}</Txt>)}</View>
  </>
);
