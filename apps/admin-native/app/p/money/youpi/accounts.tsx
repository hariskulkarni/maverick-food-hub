/** Bank accounts that receive the money of Flavrly PG. One super admin registers, another one verifies. */
import { useState } from 'react';
import { View } from 'react-native';
import { Heading, Line, Pick, useAct } from '@/components/platform-money';
import { Badge, Button, Card, Chips, Empty, Field, Screen, Txt } from '@/components/ui';
import { useSecret } from '@/lib/app-lock';
import { dayClock } from '@/lib/format';
import { ACCOUNT_ACTION, accountActions, PG_ACCOUNT, VERIFY_METHODS, type AccountAction, type PgAccount } from '@/lib/money-rules';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Accounts {
  currentUserId: string; restaurants: { id: string; name: string; featureStatus: string }[]; accounts: PgAccount[];
  pendingVpa: { restaurantId: string; restaurantName: string; pendingReceivingVpa: string; requestedAt: string | null; currentReceivingVpa: string | null }[];
}
const EMPTY = { restaurantId: '', gatewayMerchantId: '', vpa: '', legalEntityName: '', ifsc: '', accountNumber: '' };
const EFFECT: Record<AccountAction, string> = {
  VERIFY: 'New customers then pay into this account.', SUSPEND: 'It blocks new checkouts only. Payments on their way are still matched.', DISABLE_NEW: 'It blocks new checkouts only. Payments on their way are still matched.',
  ENABLE_NEW: 'New customers can pay into this account again.', REVOKE: 'It cannot be used again. It blocks new checkouts only; payments on their way are still matched.',
};

export default function ReceivingAccounts() {
  const load = useLoad<Accounts>('/api/app/admin/money/youpi/accounts', { everyMs: 30_000, on: 'money' });
  const { act, busy, notice } = useAct(load.reload);
  const [f, setF] = useState(EMPTY);
  const [adding, setAdding] = useState(false);
  const [verifying, setVerifying] = useState<{ id: string; method: string; note: string } | null>(null);
  useSecret('receiving-account', adding);
  const d = load.data;
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const nameOf = (id: string) => d?.restaurants.find((r) => r.id === id)?.name ?? d?.pendingVpa.find((r) => r.restaurantId === id)?.restaurantName ?? '';
  const full = Object.values(f).every((v) => v.trim());

  const register = async () => {
    const r = await act({
      id: 'new', path: '/api/platform/youpi/accounts', json: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim()])), done: 'Registered. Another super admin must verify it.',
      ask: { title: `Register the account of ${nameOf(f.restaurantId)}?`, body: `UPI ID ${f.vpa.trim()}, ${f.legalEntityName.trim()}, account ending in ${f.accountNumber.trim().slice(-4)}. It takes no money until another super admin verifies it.`, yes: 'Register' },
    });
    if (r) { setF(EMPTY); setAdding(false); }
  };
  const change = (a: PgAccount, x: Exclude<AccountAction, 'VERIFY'>) => act({
    id: `${a.id}${x}`, path: `/api/platform/youpi/accounts/${a.id}`, json: (reason: string) => ({ action: x, reason }), done: 'Done.',
    ask: { title: `${ACCOUNT_ACTION[x]}: ${a.restaurantName}?`, body: `UPI ID ${a.vpa}. ${EFFECT[x]}`, yes: ACCOUNT_ACTION[x], danger: x !== 'ENABLE_NEW', reason: { label: 'Reason', min: 3, max: 1000 } },
  });
  const verify = async (a: PgAccount) => {
    if (!verifying) return;
    const r = await act({
      id: `${a.id}VERIFY`, path: `/api/platform/youpi/accounts/${a.id}`, json: { action: 'VERIFY', method: verifying.method, note: verifying.note.trim() }, done: 'Verified.',
      ask: { title: `Verify the account of ${a.restaurantName}?`, body: `UPI ID ${a.vpa}, ${a.legalEntityName}, account ending in ${a.accountLast4 ?? '—'}. ${EFFECT.VERIFY}`, yes: 'Verify' },
    });
    if (r) setVerifying(null);
  };

  return (
    <Screen title="Receiving accounts" back load={load}>
      {notice}
      {d && (
        <>
          {d.pendingVpa.length > 0 && (
            <Card tone="warning">
              <Heading>Restaurants that want another UPI ID</Heading>
              <Txt>This has no effect until you register an account with the new UPI ID and another super admin verifies it.</Txt>
              {d.pendingVpa.map((p) => (
                <View key={p.restaurantId} style={{ gap: space.xs }}>
                  <Txt v="strong" translate="no">{p.restaurantName}</Txt>
                  <Line label="Now" value={p.currentReceivingVpa ?? '—'} raw />
                  <Line label="Wanted" value={p.pendingReceivingVpa} raw />
                  {p.requestedAt && <Txt v="small">{dayClock(p.requestedAt)}</Txt>}
                  <Button small kind="outline" title="Register this UPI ID" onPress={() => { setF({ ...EMPTY, restaurantId: p.restaurantId, vpa: p.pendingReceivingVpa }); setAdding(true); }} />
                </View>
              ))}
            </Card>
          )}
          {!adding ? <Button icon="add" title="Register an account" onPress={() => setAdding(true)} /> : (
            <Card>
              <Heading>Register an account</Heading>
              <Pick label="Restaurant" value={f.restaurantId} onChange={set('restaurantId')} items={d.restaurants.map((r) => ({ id: r.id, name: r.name }))} />
              <Field label="Gateway merchant ID" value={f.gatewayMerchantId} onChangeText={set('gatewayMerchantId')} autoCapitalize="none" autoCorrect={false} autoComplete="off" />
              <Field label="Receiving UPI ID" value={f.vpa} onChangeText={set('vpa')} autoCapitalize="none" autoCorrect={false} autoComplete="off" placeholder="shop@bank" />
              <Field label="Legal name, as on the bank account" value={f.legalEntityName} onChangeText={set('legalEntityName')} />
              <Field label="IFSC" value={f.ifsc} onChangeText={set('ifsc')} autoCapitalize="characters" autoCorrect={false} autoComplete="off" placeholder="ABCD0123456" />
              <Field label="Bank account number" value={f.accountNumber} onChangeText={set('accountNumber')} keyboardType="number-pad" autoComplete="off" importantForAutofill="no" hint="Used only to recognise the account. It is never stored or shown again." />
              <Button title="Register" busy={busy === 'new'} disabled={!!busy || !full} onPress={() => void register()} />
              <Button kind="outline" title="Cancel" disabled={!!busy} onPress={() => { setF(EMPTY); setAdding(false); }} />
            </Card>
          )}
          <Heading>Accounts</Heading>
          {d.accounts.length === 0 && <Empty icon="business-outline" title="No receiving accounts yet" />}
          {d.accounts.map((a) => {
            const mine = a.createdById === d.currentUserId;
            const actions = accountActions(a);
            return (
              <Card key={a.id}>
                <Txt v="strong" translate="no">{a.restaurantName}</Txt>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  <Badge text={PG_ACCOUNT[a.status]?.[0] ?? a.status} tone={PG_ACCOUNT[a.status]?.[1]} />
                  {a.disabledForNewAt && a.status === 'VERIFIED' && <Badge text="New payments off" tone="warning" />}
                </View>
                <Line label="UPI ID" value={a.vpa} raw />
                <Line label="Legal name" value={a.legalEntityName} raw />
                <Line label="Account" value={`•••• ${a.accountLast4 ?? '—'}`} raw />
                <Line label="IFSC" value={a.ifsc ?? '—'} raw />
                <Line label="Merchant" value={a.gatewayMerchantId} raw />
                <Line label="Registered" value={dayClock(a.createdAt)} />
                {a.verifiedAt && <Line label="Verified" value={dayClock(a.verifiedAt)} />}
                {a.verificationMethod && <Line label="Checked by" value={a.verificationMethod} />}
                {mine && actions.includes('VERIFY') && <Txt v="small" color="muted">You registered this account, so another super admin must verify it.</Txt>}
                {verifying?.id === a.id ? (
                  <>
                    <Txt v="strong">How did you check it?</Txt>
                    <Chips<string> value={verifying.method} onChange={(method) => setVerifying({ ...verifying, method })} items={VERIFY_METHODS.map((m) => ({ id: m, label: m }))} />
                    <Field label="What you checked" value={verifying.note} onChangeText={(note) => setVerifying({ ...verifying, note })} multiline maxLength={1000} />
                    <Button kind="success" title="Verify" busy={busy === `${a.id}VERIFY`} disabled={!!busy || !verifying.note.trim()} onPress={() => void verify(a)} />
                    <Button kind="outline" title="Cancel" disabled={!!busy} onPress={() => setVerifying(null)} />
                  </>
                ) : (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    {actions.map((x) => (
                      <Button key={x} small kind={x === 'VERIFY' ? 'success' : 'outline'} title={ACCOUNT_ACTION[x]} busy={busy === `${a.id}${x}`} disabled={!!busy || (x === 'VERIFY' && mine)}
                        onPress={() => (x === 'VERIFY' ? setVerifying({ id: a.id, method: VERIFY_METHODS[0]!, note: '' }) : void change(a, x))} />
                    ))}
                  </View>
                )}
              </Card>
            );
          })}
        </>
      )}
    </Screen>
  );
}
