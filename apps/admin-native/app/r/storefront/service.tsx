import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Note, Pick } from '@/components/menu/parts';
import { openPage, SecretField, useSure } from '@/components/money/parts';
import { useSave } from '@/components/settings/form';
import { Badge, Button, Card, Empty, Field, Screen, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { useSecret } from '@/lib/app-lock';
import { emptyValues, missingFields, SERVICE_STATUS, type Service } from '@/lib/integrations';
import { saidBy } from '@/lib/menu';
import { useSession } from '@/lib/session';
import { useOwn } from '@/lib/settings';
import { space } from '@/lib/theme';

/** One service: its keys are typed, tested, and only then saved. They stay in the memory of this screen. */
export default function ServiceSetup() {
  const { provider = '' } = useLocalSearchParams<{ provider: string }>();
  const load = useOwn<Service[]>('/api/admin/integrations');
  const s = load.data?.find((x) => x.provider === provider);
  const sure = useSure();
  const { me } = useSession();
  const { toast } = useFeedback();
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{ ok: boolean; detail?: string; error?: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const { busy, save } = useSave(Object.values(typed).some(Boolean));
  useSecret('service');
  if (!s) return <Screen title="Service" back load={load}>{load.data && <Empty icon="link-outline" title="This service is not there any more" />}</Screen>;

  const path = `/api/admin/integrations/${encodeURIComponent(s.provider)}`;
  // Names the restaurant, so the server refuses when another one is open by now.
  const own = `${path}?restaurantId=${encodeURIComponent(me?.activeRestaurantId ?? '')}`;
  const values = { ...emptyValues(s.fields), ...typed };
  const missing = missingFields(s.fields, values);
  const set = (key: string, v: string) => { setTyped((t) => ({ ...t, [key]: v })); setResult(null); };
  const test = async () => {
    setTesting(true);
    setResult(null);
    try { setResult(await api(`${path}/test`, { method: 'POST', json: { config: values }, timeoutMs: 45_000 })); } catch (e) { setResult({ ok: false, error: saidBy(e) }); } finally { setTesting(false); }
  };
  const enable = async () => {
    if ((await sure('Confirm connecting a service', { title: `Connect ${s.title}?`, body: 'Flavrly uses these keys for your restaurant from now on.', yes: 'Save and connect' })) === null) return;
    const done = await save(() => api(own, { method: 'PUT', json: { config: values }, timeoutMs: 45_000 }), `${s.title} is connected.`);
    if (!done) await load.reload();
  };
  const disconnect = async () => {
    if ((await sure('Confirm disconnecting a service', { title: `Disconnect ${s.title}?`, body: 'Everything that needs it stops until you connect it again, for example online payments.', yes: 'Disconnect', no: 'Keep it connected', danger: true })) === null) return;
    try { await api(own, { method: 'DELETE' }); toast(`${s.title} is disconnected.`); setTyped({}); setResult(null); } catch (e) { toast(saidBy(e), 'danger'); }
    await load.reload();
  };
  const state = SERVICE_STATUS[s.status];
  return (
    <Screen title={s.title} sub={s.vendor} back load={load}
      footer={result?.ok
        ? <Button title="Save and connect" icon="checkmark" busy={busy} onPress={() => void enable()} />
        : <Button title={result ? 'Test again' : 'Test the connection'} busy={testing} disabled={missing.length > 0} onPress={() => void test()} />}>
      <Card>
        <Badge text={state.text} tone={state.tone} />
        <Txt>{s.description}</Txt>
        {s.status !== 'DISCONNECTED' && s.summary && Object.entries(s.summary).map(([k, v]) => <Txt key={k} v="small" color="muted" translate="no">{`${k}: ${String(v)}`}</Txt>)}
        {s.status === 'FAILED' && s.lastError ? <Txt v="small" color="danger">{s.lastError}</Txt> : null}
        <Button kind="outline" icon="open-outline" title={`Get the keys from ${s.vendor}`} onPress={() => openPage(s.docsUrl)} />
      </Card>
      <Card style={{ gap: space.lg }}>
        <Txt v="heading">{s.status === 'CONNECTED' ? 'New keys' : 'Keys'}</Txt>
        {s.fields.map((f) => {
          const label = f.required ? f.label : `${f.label} (optional)`;
          const option = f.options?.find((o) => o.value === values[f.key]);
          return (
            <View key={f.key} style={{ gap: 6 }}>
              {f.type === 'select' && f.options?.length ? (
                <>
                  <Pick label={label} value={values[f.key]} options={f.options.map((o) => ({ id: o.value, label: o.label }))} onChange={(v) => set(f.key, v)} />
                  {option?.detail ? <Txt v="small" color="muted">{option.detail}</Txt> : null}
                </>
              ) : f.secret || f.type === 'password' ? <SecretField label={label} value={values[f.key]} placeholder={f.placeholder} onChangeText={(v) => set(f.key, v)} />
                : <Field label={label} value={values[f.key]} placeholder={f.placeholder} keyboardType={f.type === 'number' ? 'number-pad' : f.type === 'email' ? 'email-address' : 'default'} autoCapitalize="none" autoCorrect={false} autoComplete="off" onChangeText={(v) => set(f.key, v)} />}
              {f.hint ? <Txt v="small" color="muted">{f.hint}</Txt> : null}
            </View>
          );
        })}
        <Txt v="small" color="muted">The keys are saved only after the test works. They are kept encrypted and never shown again.</Txt>
      </Card>
      {result && (
        <View accessibilityLiveRegion="polite">
          <Note tone={result.ok ? 'info' : 'danger'}>{result.ok ? `The connection works. ${result.detail ?? ''}` : result.error ?? 'The service refused these keys.'}</Note>
        </View>
      )}
      {s.status === 'CONNECTED' && <Button kind="plain" icon="unlink-outline" title="Disconnect" onPress={() => void disconnect()} />}
    </Screen>
  );
}
