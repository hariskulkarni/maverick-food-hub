import { useState } from 'react';
import { Share } from 'react-native';
import { Image } from 'expo-image';
import { File, Paths } from 'expo-file-system';
import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import { Button, Card, Field, Screen, Toggle, Txt, useFeedback } from '@/components/ui';
import { Note } from '@/components/menu/parts';
import { useEdit, useSave } from '@/components/settings/form';
import { SETUP, useSetup } from '@/components/settings/setup';
import { api } from '@/lib/api';
import { saidBy } from '@/lib/menu';
import { saveStorefront, useSettings } from '@/lib/settings';
import { radius, space } from '@/lib/theme';

export default function PageLink() {
  const load = useSetup();
  const settings = useSettings();
  const { toast } = useFeedback();
  const [making, setMaking] = useState(false);
  const d = load.data;
  const a = settings.data?.storefront.announcement;
  const { v, dirty, set } = useEdit(a && { enabled: a.enabled, text: a.text });
  const { busy, save } = useSave(dirty);
  const link = d && `${d.site}/r/${d.restaurant.slug}`;
  const empty = !!v?.enabled && !v.text.trim();

  async function make() {
    setMaking(true);
    try { await api(`${SETUP}/qr`, { json: {} }); toast('QR code made'); await load.reload(); } catch (e) { toast(saidBy(e), 'danger'); } finally { setMaking(false); }
  }
  async function shareCode() {
    if (!d?.qr) return;
    try {
      const file = new File(Paths.cache, `${d.restaurant.slug}-qr.png`);
      await file.write(Uint8Array.from(atob(d.qr.image.split(',')[1]), (ch) => ch.charCodeAt(0)));
      await Sharing.shareAsync(file.uri, { mimeType: 'image/png', dialogTitle: 'QR code' });
    } catch { toast('The QR code could not be shared. Try again.', 'danger'); }
  }

  return (
    <Screen title="Link, QR code and announcement" back load={settings.data ? load : settings} footer={dirty && <Button title="Save the announcement" busy={busy} disabled={empty} onPress={() => v && void save(() => saveStorefront((now) => ({ ...now, announcement: { ...now.announcement, enabled: v.enabled, text: v.text.trim() } })), 'Announcement saved')} />}>
      {d && v && link && (
        <>
          <Card style={{ gap: space.md }}>
            <Txt v="heading">Your page</Txt>
            <Txt translate="no" selectable>{link}</Txt>
            {d.restaurant.status !== 'ACTIVE' && <Note>Customers cannot open this page until you go live.</Note>}
            <Button kind="soft" icon="share-outline" title="Share the link" onPress={() => { void Share.share({ message: link }).catch(() => {}); }} />
            <Button kind="outline" icon="copy-outline" title="Copy the link" onPress={() => { void Clipboard.setStringAsync(link).then(() => toast('Copied')); }} />
          </Card>
          <Card style={{ gap: space.md }}>
            <Txt v="heading">QR code for ordering</Txt>
            {d.qr ? (
              <>
                <Image source={{ uri: d.qr.image }} accessibilityLabel="QR code that opens your page" contentFit="contain" style={{ width: 220, height: 220, alignSelf: 'center', borderRadius: radius.md }} />
                <Txt v="small" color="muted">It opens your page and counts every scan. Print it at least 3 by 3 cm, for tables, the counter and delivery bags.</Txt>
                <Button kind="soft" icon="share-outline" title="Share or print the QR code" onPress={() => void shareCode()} />
              </>
            ) : <Button kind="soft" icon="qr-code-outline" title="Make my QR code" busy={making} onPress={() => void make()} />}
          </Card>
          <Card style={{ gap: space.md }}>
            <Txt v="heading">Announcement</Txt>
            <Toggle title="Show a line at the top of my page" value={v.enabled} onChange={(enabled) => set({ enabled })} />
            {v.enabled && <Field label="Text" hint="Best under 80 letters." value={v.text} maxLength={200} error={empty ? 'Write the text, or switch the line off.' : null} onChangeText={(text) => set({ text })} />}
          </Card>
        </>
      )}
    </Screen>
  );
}
