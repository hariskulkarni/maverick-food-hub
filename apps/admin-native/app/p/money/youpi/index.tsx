/** Flavrly PG: the connection to the gateway, and which restaurants may use it. */
import { useState } from 'react';
import { View } from 'react-native';
import { Heading, Line, useAct } from '@/components/platform-money';
import { SecretField } from '@/components/platform-money/keys';
import { Badge, Button, Card, Empty, Field, Screen, Txt } from '@/components/ui';
import { useSecret } from '@/lib/app-lock';
import { dayClock } from '@/lib/format';
import { PG_REQUEST, pgDecisions, type PgDecision } from '@/lib/money-rules';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Req { id: string; restaurantId: string; restaurantName: string; status: string; requestedAt: string }
interface Youpi { configured: boolean; summary: Record<string, unknown> | null; requests: Req[] }
const EMPTY = { baseUrl: 'http://127.0.0.1:6100', merchantId: '', webhookSecret: '', merchantKey: '', dailyLimit: '', maxAmountPaise: '' };
const whole = (v: string) => (v.trim() === '' ? undefined : /^[1-9]\d{0,11}$/.test(v.trim()) ? Number(v) : null);
const DECISION: Record<PgDecision, { label: string; body: string; done: string; danger?: boolean }> = {
  APPROVE: { label: 'Approve', body: 'It may then take payments through Flavrly PG, once its receiving account is verified.', done: 'Approved.' },
  REJECT: { label: 'Reject', body: 'It cannot take payments through Flavrly PG.', done: 'Rejected.', danger: true },
  DISABLE: { label: 'Disable', body: 'Its customers can no longer start a payment through Flavrly PG.', done: 'Disabled.', danger: true },
  RESET: { label: 'Reset', body: 'The restaurant can then ask again.', done: 'Reset.' },
};

export default function FlavrlyPg() {
  const load = useLoad<Youpi>('/api/app/admin/money/youpi', { everyMs: 30_000, on: 'money' });
  const { act, busy, notice } = useAct(load.reload);
  const [f, setF] = useState(EMPTY);
  const [edit, setEdit] = useState(false);
  useSecret('flavrly-pg', edit);
  const d = load.data;
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const daily = whole(f.dailyLimit), max = whole(f.maxAmountPaise);
  const ready = /^https?:\/\/\S+$/.test(f.baseUrl.trim()) && !!f.merchantId.trim() && !!f.webhookSecret && daily !== null && max !== null;

  const save = async () => {
    const r = await act({
      id: 'save', path: '/api/platform/youpi/config', done: 'Flavrly PG connection saved.',
      json: { baseUrl: f.baseUrl.trim(), merchantId: f.merchantId.trim(), webhookSecret: f.webhookSecret, ...(f.merchantKey ? { merchantKey: f.merchantKey } : {}), ...(daily ? { dailyLimit: daily } : {}), ...(max ? { maxAmountPaise: max } : {}) },
      ask: { title: d?.configured ? 'Replace the Flavrly PG connection?' : 'Save the Flavrly PG connection?', body: `Gateway ${f.baseUrl.trim()}, merchant ${f.merchantId.trim()}. Payments of every restaurant on Flavrly PG stop working if the details are wrong.`, yes: d?.configured ? 'Replace connection' : 'Save connection', danger: d?.configured },
    });
    if (r) { setF(EMPTY); setEdit(false); }
  };
  const decide = (r: Req, x: PgDecision) => act({
    id: `${r.id}${x}`, path: `/api/platform/youpi/${r.restaurantId}/decision`, json: { decision: x }, done: DECISION[x].done,
    ask: { title: `${DECISION[x].label}: ${r.restaurantName}?`, body: DECISION[x].body, yes: DECISION[x].label, danger: DECISION[x].danger },
  });

  return (
    <Screen title="Flavrly PG" back load={load}>
      {notice}
      {d && (
        <>
          <Card>
            <Heading>Connection</Heading>
            <Badge text={d.configured ? 'Connected' : 'Not configured'} tone={d.configured ? 'success' : 'warning'} />
            {Object.entries(d.summary ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => <Line key={k} label={k} value={String(v)} raw />)}
            {!edit ? <Button kind="soft" title={d.configured ? 'Replace connection' : 'Set up the connection'} onPress={() => setEdit(true)} /> : (
              <>
                <Txt color="muted">You find the merchant ID and the webhook secret in Flavrly PG Admin. Secrets are encrypted and never shown again.</Txt>
                <Field label="Gateway base URL" value={f.baseUrl} onChangeText={set('baseUrl')} autoCapitalize="none" autoCorrect={false} keyboardType="url" hint="Leave it as it is unless the gateway moved." />
                <Field label="Merchant ID" value={f.merchantId} onChangeText={set('merchantId')} autoCapitalize="none" autoCorrect={false} autoComplete="off" />
                <SecretField label="Webhook secret" value={f.webhookSecret} onChange={set('webhookSecret')} />
                <SecretField label="Merchant API key (optional)" value={f.merchantKey} onChange={set('merchantKey')} hint="Only if the gateway uses a separate key to create payments." />
                <Field label="Daily limit in transactions (optional)" value={f.dailyLimit} onChangeText={set('dailyLimit')} keyboardType="number-pad" error={daily === null ? 'Enter a whole number.' : null} />
                <Field label="Highest amount in paise (optional)" value={f.maxAmountPaise} onChangeText={set('maxAmountPaise')} keyboardType="number-pad" error={max === null ? 'Enter a whole number.' : null} hint="₹1 is 100 paise." />
                <Button title={d.configured ? 'Replace connection' : 'Save connection'} busy={busy === 'save'} disabled={!!busy || !ready} onPress={() => void save()} />
                <Button kind="outline" title="Cancel" disabled={!!busy} onPress={() => { setF(EMPTY); setEdit(false); }} />
              </>
            )}
          </Card>
          <Heading>Requests of restaurants</Heading>
          {d.requests.length === 0 && <Empty title="No restaurant has asked for Flavrly PG yet" />}
          {d.requests.map((r) => (
            <Card key={r.id}>
              <Txt v="strong" translate="no">{r.restaurantName}</Txt>
              <Badge text={PG_REQUEST[r.status]?.[0] ?? r.status} tone={PG_REQUEST[r.status]?.[1]} />
              <Txt v="small" color="muted">{`Asked ${dayClock(r.requestedAt)}`}</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {pgDecisions(r.status).map((x) => <Button key={x} small kind={x === 'APPROVE' ? 'success' : 'outline'} title={DECISION[x].label} busy={busy === `${r.id}${x}`} disabled={!!busy} onPress={() => void decide(r, x)} />)}
              </View>
            </Card>
          ))}
        </>
      )}
    </Screen>
  );
}
