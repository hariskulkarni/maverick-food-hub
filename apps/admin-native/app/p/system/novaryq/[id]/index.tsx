import { useState } from 'react';
import { View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Note, useUnsaved } from '@/components/menu/parts';
import { Head, useSteps, Wrap } from '@/components/people/parts';
import { Fact } from '@/components/riders/parts';
import { at, HEALTH, send, SWITCH_OFF, type Overview } from '@/components/system/novaryq';
import { Badge, Button, Card, Field, Row, Screen, Toggle, Txt, useFeedback } from '@/components/ui';
import { useSecret } from '@/lib/app-lock';
import { dayClock } from '@/lib/format';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

type Steps = ReturnType<typeof useSteps>;
interface Part { id: string; name: string; d: Overview; steps: Steps }

export default function NovaryqRestaurant() {
  const router = useRouter();
  const { id, name = 'this restaurant' } = useLocalSearchParams<{ id: string; name?: string }>();
  const load = useLoad<Overview>(at(id));
  const steps = useSteps(load.reload);
  const { c } = useTheme();
  const d = load.data;
  const health = d && (HEALTH[d.health] ?? HEALTH.not_connected!);
  const part = d && { id, name, d, steps };
  const todo: [boolean, string][] = d ? [
    [d.status === 'CONNECTED', 'Connect the Novaryq India account'], [d.branches.some((b) => b.location), 'Link the branches'],
    [d.linkedItems > 0, 'Link the dishes'], [!!d.lastWebhook, 'Add the Flavrly address in Novaryq and send a test'], [d.menuMaster, 'Let the menu come from Novaryq'],
  ] : [];
  return (
    <Screen title={name} sub="Novaryq POS" back load={load}>
      {d && part && health && (
        <>
          {!d.flagEnabled && <Note>{SWITCH_OFF}</Note>}
          <Card>
            <Badge text={health.label} tone={health.tone} icon={health.icon} />
            <Txt color="muted">{`${d.counts.SENT ?? 0} sent, ${d.counts.PENDING ?? 0} waiting, ${d.counts.FAILED ?? 0} failed, ${d.counts.DEAD ?? 0} given up`}</Txt>
            {todo.map(([done, text]) => (
              <View key={text} accessible accessibilityState={{ checked: done }} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
                <Ionicons name={done ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={done ? c.success : c.muted} />
                <Txt style={{ flex: 1 }}>{text}</Txt>
              </View>
            ))}
            <Txt v="small" color="muted">Only Novaryq India accounts that sell in rupees can be connected. Every change here is written in the audit log. The restaurant sees the same settings.</Txt>
          </Card>
          <Card style={{ paddingVertical: space.xs }}>
            <Row icon="restaurant" title="Link the dishes" sub={`${d.linkedItems} dishes linked`} onPress={() => router.push({ pathname: '/p/system/novaryq/[id]/items', params: { id } })} />
            <Row icon="list" title="Orders sent and messages received" onPress={() => router.push({ pathname: '/p/system/novaryq/[id]/log', params: { id } })} />
          </Card>
          <Connection {...part} />
          <Webhook d={d} />
          <Branches {...part} />
          <MenuMaster {...part} />
        </>
      )}
    </Screen>
  );
}

const saved = (x?: string) => (x && x !== '(not set)' ? 'Saved. Leave it empty to keep it.' : undefined);

function Connection({ id, name, d, steps: { busy, guard, toast } }: Part) {
  const { c } = useTheme();
  const old = { baseUrl: d.summary?.baseUrl ?? 'https://novaryq.in', clientId: d.summary?.clientId ?? '', enabled: d.enabled };
  const [v, setV] = useState<Partial<typeof old>>({});
  const [secret, setSecret] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  useSecret('novaryq', !!(secret || webhookSecret));
  useUnsaved(!!(secret || webhookSecret));
  const now = { ...old, ...v };
  const off = !d.flagEnabled || !!busy;
  const save = () => guard('save', { title: `Connect ${name} to Novaryq?`, body: now.enabled ? 'The connection is tested first. New orders are then sent to the Novaryq kitchen.' : 'The connection is tested and saved. No orders are sent yet.', yes: 'Test and save' }, async () => {
    const r = await send(id, '', 'PUT', { ...now, secret, webhookSecret });
    setSecret(''); setWebhookSecret(''); setV({});
    toast(r.detail ?? 'Saved');
  });
  const remove = () => guard('remove', { title: `Disconnect ${name} from Novaryq?`, body: 'New orders are no longer sent to its POS.', yes: 'Disconnect', danger: true }, async () => { await send(id, '', 'DELETE'); setV({}); toast('Disconnected'); });
  return (
    <Card>
      <Head>Connection</Head>
      <Txt v="small" color="muted">In Novaryq, open Developer and API keys and make a live key that may read the menu and read and write orders. Novaryq shows its secret only once. Flavrly saves it encrypted and never shows it again.</Txt>
      <Field label="Novaryq address" value={now.baseUrl} onChangeText={(baseUrl) => setV({ ...v, baseUrl })} editable={!off} keyboardType="url" autoCapitalize="none" autoCorrect={false} />
      <Field label="API key" value={now.clientId} onChangeText={(clientId) => setV({ ...v, clientId })} editable={!off} autoCapitalize="none" autoCorrect={false} />
      <Field label="API secret" value={secret} onChangeText={setSecret} editable={!off} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="off" importantForAutofill="no" hint={saved(d.summary?.secret)} />
      <Field label="Signing secret of the webhook" value={webhookSecret} onChangeText={setWebhookSecret} editable={!off} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="off" importantForAutofill="no" hint={saved(d.summary?.webhookSecret)} />
      <Toggle title="Send new orders to Novaryq" value={now.enabled} disabled={off} onChange={(enabled) => setV({ ...v, enabled })} />
      <Button title="Test and save" busy={busy === 'save'} disabled={off} onPress={() => void save()} />
      <Button kind="outline" title="Test the connection" busy={busy === 'test'} disabled={off || d.status === 'DISCONNECTED'} onPress={() => void guard('test', { title: 'Test the connection?', body: 'Flavrly asks Novaryq with the saved key. Nothing is changed in the menu or the orders.', yes: 'Test' }, async () => toast((await send(id, '/test', 'POST')).detail ?? 'Connected'))} />
      {d.status !== 'DISCONNECTED' && <Button kind="danger" title="Disconnect" busy={busy === 'remove'} disabled={off} onPress={() => void remove()} />}
      <Txt v="small" color="muted">{d.lastTestedAt ? `Last tested ${dayClock(d.lastTestedAt)}` : 'Never tested'}</Txt>
      {d.lastError ? <Txt v="small" translate="no" style={{ color: c.danger }}>{d.lastError}</Txt> : null}
    </Card>
  );
}

function CopyLine({ label, value }: { label: string; value: string }) {
  const { toast } = useFeedback();
  return (
    <View style={{ gap: space.xs }}>
      <Txt v="small" color="muted">{label}</Txt>
      <Txt translate="no" selectable>{value}</Txt>
      <Button kind="outline" icon="copy" title="Copy" onPress={() => void Clipboard.setStringAsync(value).then(() => toast('Copied'))} />
    </View>
  );
}

function Webhook({ d }: { d: Overview }) {
  return (
    <Card>
      <Head>Messages from Novaryq</Head>
      <CopyLine label="1. In Novaryq, open Developer and Webhooks and add this address" value={d.webhookUrl} />
      <Txt v="small" color="muted">2. Tick these events</Txt>
      <Txt translate="no">{d.webhookEvents.join(', ')}</Txt>
      <Txt v="small" color="muted">3. Novaryq shows a signing secret once. Paste it above and save, then send a test from Novaryq.</Txt>
      <Txt>{d.lastWebhook ? `Last message ${dayClock(d.lastWebhook.at)}` : 'No message yet'}</Txt>
      {d.lastWebhook && <Txt v="small" color="muted" translate="no">{d.lastWebhook.event}</Txt>}
      {d.restaurantUrl && <CopyLine label="Page of the restaurant. In Novaryq, paste it under Admin, Integrations, Flavrly. Visitors who order online then come here; the POS, kitchen and tables stay as they are." value={d.restaurantUrl} />}
      {d.restaurantUrl && !d.restaurantUrlAccepted && <Note>Novaryq takes only https addresses on flavrly.in, so it will refuse this one.</Note>}
    </Card>
  );
}

function Branches({ id, d, steps: { busy, guard, toast } }: Part) {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const off = !d.flagEnabled || !!busy;
  return (
    <Card>
      <Head>Branches</Head>
      <Txt v="small" color="muted">Only linked branches send orders. The number of each location is in Novaryq under Admin, Integrations, Flavrly.</Txt>
      {d.branches.map((b) => {
        const value = draft[b.id] ?? b.location?.novaryqLocationId ?? '';
        return (
          <View key={b.id} style={{ gap: space.sm, paddingVertical: space.sm }}>
            <Txt v="strong" translate="no">{b.name}</Txt>
            <Wrap><Badge text={b.location ? 'Linked' : 'Not linked'} tone={b.location ? 'success' : 'neutral'} icon={b.location ? 'link' : 'ellipse-outline'} />{b.location && <Badge text={b.location.currency} />}</Wrap>
            <Field label="Location in Novaryq" value={value} onChangeText={(x) => setDraft({ ...draft, [b.id]: x })} editable={!off} autoCapitalize="none" autoCorrect={false} />
            <Button kind="soft" title="Save" busy={busy === b.id} disabled={off || !value.trim() || value === b.location?.novaryqLocationId}
              onPress={() => void guard(b.id, { title: `Link ${b.name}?`, body: 'Its new orders then go to this Novaryq location.', yes: 'Link' }, async () => { const r = await send(id, '/locations', 'PUT', { branchId: b.id, novaryqLocationId: value.trim() }); toast(`Linked, ${r.itemCount ?? 0} dishes in Novaryq`); })} />
            {b.location && <Button kind="outline" title="Unlink" busy={busy === `un-${b.id}`} disabled={off}
              onPress={() => void guard(`un-${b.id}`, { title: `Unlink ${b.name}?`, body: 'Its orders are no longer sent to Novaryq.', yes: 'Unlink', danger: true }, async () => { await send(id, `/locations?branchId=${encodeURIComponent(b.id)}`, 'DELETE'); setDraft(({ [b.id]: _, ...rest }) => rest); toast('Unlinked'); })} />}
          </View>
        );
      })}
    </Card>
  );
}

function MenuMaster({ id, name, d, steps: { busy, guard, toast } }: Part) {
  const off = !d.flagEnabled || !!busy;
  const set = (on: boolean, allowPriceOverride: boolean, q: { title: string; body: string; yes: string }) => void guard('master', q, async () => { await send(id, '/menu-master', 'PUT', { on, allowPriceOverride }); toast('Saved'); });
  return (
    <Card>
      <Head>Who leads the menu</Head>
      <Toggle title="The menu comes from Novaryq" sub="Names, prices and sold-out marks of linked dishes come from Novaryq and cannot be changed on Flavrly." value={d.menuMaster} disabled={off}
        onChange={(on) => set(on, d.allowPriceOverride, on ? { title: `Let Novaryq lead the menu of ${name}?`, body: 'Linked dishes can then be changed in Novaryq only.', yes: 'Let Novaryq lead' } : { title: `Edit the menu of ${name} on Flavrly again?`, body: 'Changes in Novaryq no longer come here.', yes: 'Edit it here' })} />
      {d.menuMaster && <Toggle title="Allow other prices on Flavrly" sub="A linked dish may have its own price here." value={d.allowPriceOverride} disabled={off}
        onChange={(yes) => set(true, yes, { title: yes ? 'Allow other prices on Flavrly?' : 'Use the Novaryq prices only?', body: 'This changes what customers pay for linked dishes.', yes: 'Save' })} />}
      {d.manageUrl && <Fact label="Menu in Novaryq" raw>{d.manageUrl}</Fact>}
    </Card>
  );
}
