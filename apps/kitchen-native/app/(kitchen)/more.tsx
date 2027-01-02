import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Button, Card, Chips, Note, Row, Screen, Txt, useFeedback } from '@/components/ui';
import { API_BASE, APP_VERSION } from '@/lib/api';
import { checkUpdate } from '@/lib/app-update';
import { day } from '@/lib/format';
import { APP_LANGS, getLang, setLang, useLang } from '@/lib/i18n';
import { setPrefs, usePrefs, type Prefs } from '@/lib/prefs';
import { useSession } from '@/lib/session';
import * as alarm from '@/modules/kitchen-alarm';

const THEMES: { id: Prefs['theme']; label: string }[] = [{ id: 'restaurant', label: 'As the restaurant chose' }, { id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }, { id: 'device', label: 'Like the tablet' }];
const SIZES: { id: Prefs['textSize']; label: string }[] = [{ id: 'restaurant', label: 'As the restaurant chose' }, { id: 'S', label: 'Small' }, { id: 'M', label: 'Normal' }, { id: 'L', label: 'Large' }, { id: 'XL', label: 'Very large' }];

export default function More() {
  const router = useRouter();
  const { me, signOut } = useSession();
  const { ask, toast } = useFeedback();
  const lang = useLang();
  const prefs = usePrefs();
  const [busy, setBusy] = useState<'update' | 'out' | null>(null);

  async function leave() {
    const yes = await ask({ title: 'Sign out of this tablet?', body: 'New orders do not ring here until somebody signs in again with email, password and code.', yes: 'Sign out', no: 'Stay signed in', danger: true });
    if (yes === null) return;
    setBusy('out');
    await signOut();
  }
  async function update() {
    setBusy('update');
    try { toast((await checkUpdate()) ? 'There is a new version. Download it below.' : 'This is the newest version.', 'info'); } catch { toast('No answer. Check the internet and try again.', 'danger'); } finally { setBusy(null); }
  }
  return (
    <Screen title="More">
      <Card>
        <Row icon="shield-checkmark" tone="primary" title="Alarm check" sub="Is everything ready to ring? Try it here." onPress={() => router.push('/check')} />
        <Row icon="book" title="Help" sub="Guides for the kitchen" onPress={() => router.push('/help')} />
        <Row icon="school" title="Training" sub="Food safety and kitchen lessons" onPress={() => router.push('/help/training')} />
      </Card>
      <Card style={{ paddingHorizontal: 0 }}>
        <Txt v="heading" style={{ paddingHorizontal: 16 }}>Language</Txt>
        <Chips value={lang} onChange={(l) => { setLang(l); alarm.start({ base: API_BASE, lang: getLang() }); }} items={APP_LANGS.map((l) => ({ id: l.code, label: l.name, raw: true }))} />
        <Txt v="heading" style={{ paddingHorizontal: 16 }}>Colours</Txt>
        <Chips value={prefs.theme} onChange={(theme) => setPrefs({ theme })} items={THEMES} />
        <Txt v="heading" style={{ paddingHorizontal: 16 }}>Text size of the orders</Txt>
        <Chips value={prefs.textSize} onChange={(textSize) => setPrefs({ textSize })} items={SIZES} />
      </Card>
      <Note tone="neutral">Tickets do not print by themselves from this app. If yours print automatically today, keep the kitchen screen of the website open on the computer that prints.</Note>
      <Card>
        <Row icon="person" raw title={me?.name ?? me?.email ?? ''} sub={me?.name ? me.email ?? undefined : undefined} />
        {me?.restaurants.map((r) => <Row key={r.id} icon="storefront" raw title={r.name} sub={r.branches.map((b) => b.name).join(', ')} />)}
        {me?.ends ? <Txt v="small" color="muted">{`This tablet stays signed in until ${day(me.ends)}.`}</Txt> : null}
        <Button kind="outline" icon="log-out" title="Sign out" busy={busy === 'out'} onPress={() => void leave()} />
      </Card>
      <Card>
        <Txt v="heading">About this app</Txt>
        <Txt color="muted">{`Flavrly Kitchen, version ${APP_VERSION}`}</Txt>
        <Button kind="outline" icon="cloud-download" title="Look for a new version" busy={busy === 'update'} onPress={() => void update()} />
      </Card>
    </Screen>
  );
}
