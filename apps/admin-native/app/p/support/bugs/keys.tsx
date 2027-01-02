import { useState } from 'react';
import * as Clipboard from 'expo-clipboard';
import { Note, Segments } from '@/components/menu/parts';
import { confirmIdentity } from '@/components/platform/hooks';
import { useQuickActions } from '@/components/shell';
import { Badge, Button, Card, Empty, Field, Screen, Txt, useFeedback } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useSecret } from '@/lib/app-lock';
import { dayClock } from '@/lib/format';
import { saidBy } from '@/lib/menu';
import { useLoad } from '@/lib/use-load';

interface Key { id: string; label: string; expiresAt: string; revokedAt: string | null; lastUsedAt: string | null }

const stateOf = (k: Key) => (k.revokedAt ? 'off' : Date.parse(k.expiresAt) < Date.now() ? 'expired' : 'works');

export default function BugKeys() {
  const { ask, toast } = useFeedback();
  const load = useLoad<{ keys: Key[] }>('/api/platform/bugs/keys');
  const [name, setName] = useState('');
  const [days, setDays] = useState(90);
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useSecret('bug-keys', !!token);
  useQuickActions(null);

  async function change(what: string, job: () => Promise<void>) {
    setBusy(what);
    try { await job(); } catch (e) { toast(what === 'new' && e instanceof ApiError && e.status === 403 ? 'Sign in with your Google Authenticator code first. Creating a key needs it.' : saidBy(e), 'danger'); }
    await load.reload();
    setBusy(null);
  }
  async function create() {
    const no = await confirmIdentity('Create an access key');
    if (no !== null) { if (no) toast(no, 'danger'); return; }
    if ((await ask({ title: `Create the key "${name.trim()}"?`, body: 'Anyone who has the key can read every bug report and picture.', yes: 'Create key' })) === null) return;
    await change('new', async () => {
      const r = await api<{ token: string }>('/api/platform/bugs/keys', { json: { label: name.trim(), days } });
      setToken(r.token);
      setName('');
    });
  }
  async function revoke(k: Key) {
    const no = await confirmIdentity('Switch off an access key');
    if (no !== null) { if (no) toast(no, 'danger'); return; }
    if ((await ask({ title: `Switch off the key "${k.label}"?`, body: 'Anything that uses it stops working at once.', yes: 'Switch off', danger: true })) === null) return;
    await change(k.id, async () => { await api(`/api/platform/bugs/keys/${k.id}`, { method: 'DELETE' }); toast('Key switched off'); });
  }
  return (
    <Screen title="Access keys" sub="For Claude" back load={load}>
      <Txt color="muted">A key lets a script on your computer download the bug reports and pictures. It can only read bug reports.</Txt>
      <Txt color="muted">Anyone with the key can see them. Keep it on your own computer, and never put it in the code or on GitHub.</Txt>
      {token ? (
        <Card tone="warning">
          <Txt v="heading">Copy this key now. It is not shown again.</Txt>
          <Txt translate="no" selectable>{token}</Txt>
          <Button icon="copy-outline" title="Copy" onPress={() => void Clipboard.setStringAsync(token).then(() => toast('Copied'), () => toast('Could not copy. Select the key and copy it yourself.', 'danger'))} />
          <Button kind="plain" title="I saved it" onPress={() => setToken(null)} />
        </Card>
      ) : (
        <Card>
          <Txt v="heading">New key</Txt>
          <Field label="Name" value={name} onChangeText={setName} maxLength={60} placeholder="My laptop" />
          <Segments<number> label="Works for" value={days} options={[{ id: 7, label: '7 days' }, { id: 30, label: '30 days' }, { id: 90, label: '90 days' }, { id: 365, label: '1 year' }]} onChange={setDays} />
          <Button icon="key-outline" title="Create key" busy={busy === 'new'} disabled={name.trim().length < 2 || !!busy} onPress={() => void create()} />
        </Card>
      )}
      {load.data?.keys.length === 0 && <Empty icon="key-outline" title="No keys yet" />}
      {load.data?.keys.map((k) => {
        const state = stateOf(k);
        return (
          <Card key={k.id}>
            <Txt v="strong" translate="no">{k.label}</Txt>
            <Badge text={state === 'off' ? 'Switched off' : state === 'expired' ? 'Expired' : `Works until ${dayClock(k.expiresAt)}`} tone={state === 'works' ? 'success' : 'neutral'} />
            <Txt v="small" color="muted">{k.lastUsedAt ? `Last used ${dayClock(k.lastUsedAt)}` : 'Never used'}</Txt>
            {state === 'works' && <Button kind="outline" title="Switch off" busy={busy === k.id} disabled={!!busy} onPress={() => void revoke(k)} />}
          </Card>
        );
      })}
      {token && <Note>Save it in the file ~/.flavrly/bug-reports-key on your computer.</Note>}
    </Screen>
  );
}
