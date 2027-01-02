import { useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { big, Head, ShownOnce, useSteps, Wrap } from '@/components/people/parts';
import { Fact } from '@/components/riders/parts';
import { Badge, Button, Card, Field, Screen, Sheet, Txt } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useSecret } from '@/lib/app-lock';
import { dayClock } from '@/lib/format';
import { radius, space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Security {
  totpEnabled: boolean; allowlist: string[]; lockoutMinutes: number; discovery: { radiusKm: number; min: number; max: number; default: number };
  otpMode: 'demo' | 'production'; otpDemo: boolean; retentionOn: boolean; retentionRows: { key: string; label: string; days: number; due: number }[];
  recentFailures: { id: string; createdAt: string; reason: string; who: string; ip: string }[];
}
interface Setup { secret: string; qrDataUrl: string }
const PATH = '/api/platform/security';
const whole = (text: string, min: number, max: number) => (/^\d+$/.test(text.trim()) && Number(text) >= min && Number(text) <= max ? Number(text) : null);

export default function SecurityPage() {
  const load = useLoad<Security>('/api/app/admin/system/security');
  const { busy, guard, ask, toast } = useSteps(load.reload);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [typed, setTyped] = useState<{ list?: string; lockout?: string; radius?: string }>({});
  const d = load.data;
  const list = typed.list ?? d?.allowlist.join('\n') ?? '';
  const lockout = typed.lockout ?? String(d?.lockoutMinutes ?? '');
  const km = typed.radius ?? String(d?.discovery.radiusKm ?? '');
  const minutes = whole(lockout, 1, 1440);
  const distance = d && /^\d+(\.\d+)?$/.test(km.trim()) && Number(km) >= d.discovery.min && Number(km) <= d.discovery.max ? Number(km) : null;
  const lines = list.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const patch = (json: object) => api(PATH, { method: 'PATCH', json });
  const changed = !!d && (lines.join() !== d.allowlist.join() || lockout !== String(d.lockoutMinutes));

  const save = () => guard('save', {
    title: 'Save the sign-in rules?', yes: 'Save', danger: lines.length > 0,
    body: `${lines.length ? `Super admins can then sign in only from these ${lines.length} addresses.` : 'Super admins can sign in from any address.'} After 5 wrong tries the account is locked for ${minutes} minutes.`,
  }, async () => {
    const json = { allowlist: lines, lockoutMinutes: minutes };
    try { await patch(json); } catch (e) {
      if (!(e instanceof ApiError) || e.code !== 'own_ip_missing') throw e;
      if ((await ask({ title: 'Save it anyway?', body: e.message, yes: 'Save it anyway', danger: true })) === null) return;
      await patch({ ...json, confirmOwnIpMissing: true });
    }
    setTyped({ radius: typed.radius });
    toast('Saved');
  });
  const startSetup = () => guard('totp', { title: 'Set up two-step sign-in?', body: 'You scan a code with an authenticator app and type the 6 digits that it shows. It is on only after that.', yes: 'Start' }, async () => {
    setSetup(await api<Setup>(`${PATH}/totp/setup`, { method: 'POST' }));
  });
  const switchOff = () => guard('totp', { title: 'Switch off two-step sign-in for the super admin account?', body: 'Then a password alone is enough here.', yes: 'Switch it off', danger: true }, async () => {
    await api(`${PATH}/totp/verify`, { method: 'DELETE' });
    toast('Two-step sign-in is off');
  });
  const saveRadius = () => guard('radius', { title: `Show restaurants within ${distance} km?`, body: 'Customers see only restaurants that are this near and also deliver to them.', yes: 'Save' }, async () => {
    await api('/api/platform/discovery-radius', { method: 'PUT', json: { radiusKm: distance } });
    setTyped({ ...typed, radius: undefined });
    toast('Saved');
  });
  const otp = (mode: 'demo' | 'production') => guard('otp', {
    title: mode === 'demo' ? 'Show sign-in codes on the screen?' : 'Send sign-in codes by SMS?', yes: mode === 'demo' ? 'Show them on the screen' : 'Send by SMS', danger: mode === 'demo',
    body: mode === 'demo' ? 'Anyone could read the code of another number. Never use this with real customers.' : 'Codes go out through MSG91 and never show on the screen. The MSG91 account needs SMS balance.',
  }, async () => { await patch({ otpMode: mode }); toast('Saved'); });
  const retention = (on: boolean) => guard('retention', on
    ? { title: 'Switch on automatic deletion?', body: `${d!.retentionRows.reduce((s, r) => s + r.due, 0).toLocaleString('en-IN')} rows counted here are deleted at the next daily run and cannot be brought back.`, yes: 'Switch it on', danger: true }
    : { title: 'Switch off automatic deletion?', body: 'Nothing is deleted from then on.', yes: 'Switch it off' }, async () => { await patch({ dataRetention: on }); toast(on ? 'Automatic deletion is on' : 'Automatic deletion is off'); });

  return (
    <Screen title="Platform security" back load={load} footer={changed && <Button title="Save the sign-in rules" busy={busy === 'save'} disabled={!!busy || minutes === null} onPress={() => void save()} />}>
      {d && (
        <>
          <Card>
            <Head>Two-step sign-in</Head>
            <Badge text={d.totpEnabled ? 'On' : 'Off'} tone={d.totpEnabled ? 'success' : 'warning'} icon={d.totpEnabled ? 'shield-checkmark' : 'warning'} />
            <Txt color="muted">A code of an authenticator app at sign-in, for the super admin account.</Txt>
            {d.totpEnabled
              ? <Button kind="outline" icon="close" title="Switch it off" busy={busy === 'totp'} disabled={!!busy} onPress={() => void switchOff()} />
              : <Button icon="shield-checkmark" title="Set it up" busy={busy === 'totp'} disabled={!!busy} onPress={() => void startSetup()} />}
          </Card>

          <Card>
            <Head>Where super admins may sign in</Head>
            <Field label="Allowed addresses, one on each line" value={list} onChangeText={(v) => setTyped({ ...typed, list: v })} multiline autoCapitalize="none" autoCorrect={false} keyboardType="default" placeholder={'203.0.113.4\n10.0.0.0/8'} style={{ minHeight: 120, textAlignVertical: 'top' }}
              hint="Empty: from everywhere. The address of a phone changes often, so a wrong list can lock you out." />
            <Field label="Lock after 5 wrong tries, in minutes" value={lockout} onChangeText={(v) => setTyped({ ...typed, lockout: v })} keyboardType="number-pad" maxLength={4} error={minutes === null ? 'A whole number from 1 to 1440' : null} />
          </Card>

          <Card>
            <Head>How far customers see restaurants</Head>
            <Txt color="muted">Customers see only restaurants with a branch within this distance that also delivers to them.</Txt>
            <Field label="Distance in km" value={km} onChangeText={(v) => setTyped({ ...typed, radius: v })} keyboardType="decimal-pad" maxLength={6} hint={`From ${d.discovery.min} to ${d.discovery.max} km. Normal is ${d.discovery.default} km.`} error={distance === null ? `From ${d.discovery.min} to ${d.discovery.max} km` : null} />
            <Button kind="outline" title="Save the distance" busy={busy === 'radius'} disabled={!!busy || distance === null || distance === d.discovery.radiusKm} onPress={() => void saveRadius()} />
          </Card>

          {d.otpDemo && (
            <Card tone={d.otpMode === 'demo' ? 'warning' : undefined}>
              <Head>Sign-in codes of customers</Head>
              <Badge text={d.otpMode === 'demo' ? 'Shown on the screen (demo)' : 'Sent by SMS'} tone={d.otpMode === 'demo' ? 'danger' : 'success'} icon={d.otpMode === 'demo' ? 'warning' : 'chatbox'} />
              <Txt v="small">{d.otpMode === 'demo' ? 'Anyone could read the code of another number. Change this before real customers use it.' : 'Codes go out through MSG91 and never show on the screen.'}</Txt>
              <Button kind="outline" title={d.otpMode === 'demo' ? 'Send codes by SMS' : 'Show codes on the screen'} busy={busy === 'otp'} disabled={!!busy} onPress={() => void otp(d.otpMode === 'demo' ? 'production' : 'demo')} />
            </Card>
          )}

          <Card>
            <Head>Delete old personal data</Head>
            <Badge text={d.retentionOn ? 'On' : 'Off'} tone={d.retentionOn ? 'success' : 'neutral'} icon={d.retentionOn ? 'checkmark-circle' : 'pause-circle'} />
            <Txt color="muted">{d.retentionOn ? 'Old rows are deleted once a day.' : 'Nothing is deleted now. This is what each rule would delete today.'}</Txt>
            <Txt v="small" color="muted">Orders, payments, invoices and the audit log are never touched.</Txt>
            {d.retentionRows.map((r) => (
              <View key={r.key}>
                <Fact label={r.label}>{r.due.toLocaleString('en-IN')}</Fact>
                <Txt v="small" color="muted">{`Kept for ${r.days} days`}</Txt>
              </View>
            ))}
            <Button kind={d.retentionOn ? 'outline' : 'danger'} title={d.retentionOn ? 'Switch it off' : 'Switch it on'} busy={busy === 'retention'} disabled={!!busy} onPress={() => void retention(!d.retentionOn)} />
          </Card>

          <Card>
            <Head>Failed sign-ins</Head>
            {d.recentFailures.length === 0 && <Txt color="muted">None recorded.</Txt>}
            {d.recentFailures.map((f) => (
              <View key={f.id} style={{ gap: 2, paddingVertical: space.sm }}>
                <Wrap><Badge text={f.reason === 'locked_out' ? 'Locked' : f.reason.replace(/_/g, ' ')} tone={f.reason === 'locked_out' ? 'danger' : 'neutral'} icon="key" /></Wrap>
                <Txt translate="no">{f.who}</Txt>
                <Txt v="small" color="muted">{dayClock(f.createdAt)}</Txt>
                <Txt v="small" color="muted" translate="no">{f.ip}</Txt>
              </View>
            ))}
          </Card>
        </>
      )}
      {setup && <SetupSheet setup={setup} onClose={() => setSetup(null)} onDone={() => { setSetup(null); toast('Two-step sign-in is on'); void load.reload(); }} />}
    </Screen>
  );
}

/** The key lives in this sheet only and is gone when it closes. */
function SetupSheet({ setup, onClose, onDone }: { setup: Setup; onClose: () => void; onDone: () => void }) {
  useSecret('totp-setup');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const verify = async () => {
    setBusy(true);
    setError(null);
    try { await api(`${PATH}/totp/verify`, { json: { token: code } }); onDone(); } catch (e) { setError((e as ApiError).message); setCode(''); } finally { setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} title="Set up two-step sign-in" busy={busy}>
      <Txt color="muted">Scan this with an authenticator app, or copy the key into the app on this phone. Then type the 6 digits that it shows.</Txt>
      {/* White around the code in the dark theme too: scanners need it. */}
      <View style={{ alignSelf: 'center', backgroundColor: '#fff', padding: space.md, borderRadius: radius.md }}>
        <Image source={setup.qrDataUrl} cachePolicy="none" style={{ width: 220, height: 220 }} accessibilityLabel="Code for the authenticator app" />
      </View>
      <ShownOnce title="Key for the authenticator app" body="It is shown only now. Keep it secret." value={setup.secret} />
      <Field label="6 digits" value={code} onChangeText={(v) => setCode(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={6} autoComplete="one-time-code" error={error} />
      <Button title="Switch it on" busy={busy} disabled={code.length < 6} onPress={() => void verify()} />
      <Button kind="plain" style={big} title="Cancel" disabled={busy} onPress={onClose} />
    </Sheet>
  );
}
