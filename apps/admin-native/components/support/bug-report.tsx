/** "Report a problem": the same report the website sends. The person adds the picture; the app takes none by itself. */
import { useState } from 'react';
import { PixelRatio, Platform, useWindowDimensions } from 'react-native';
import * as Application from 'expo-application';
import * as Device from 'expo-device';
import { Image } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuickActions } from '@/components/shell';
import { Button, Card, Empty, Field, Screen, Txt } from '@/components/ui';
import { api, ApiError, APP_VERSION } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { filePart, saidBy } from '@/lib/menu';
import { useDraft } from '@/lib/support-drafts';
import { radius, useTheme } from '@/lib/theme';

export function ReportBug({ side }: { side: '/admin' | '/platform' }) {
  const { c } = useTheme();
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  /** The screen the person came from, when the screen that opens this one says so. */
  const { from } = useLocalSearchParams<{ from?: string }>();
  const [message, setMessage, clear] = useDraft('bug-report');
  const [contact, setContact] = useState('');
  const [picture, setPicture] = useState<{ uri: string; ratio: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  useQuickActions(null);

  async function choose() {
    setError(null);
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
      const a = r.canceled ? undefined : r.assets[0];
      if (!a) return;
      const photo = ImageManipulator.manipulate(a.uri);
      const long = Math.max(a.width, a.height);
      if (long > 2400) photo.resize({ width: Math.round((a.width * 2400) / long) });
      const { uri } = await (await photo.renderAsync()).saveAsync({ compress: 0.8, format: SaveFormat.JPEG });
      setPicture({ uri, ratio: a.width / a.height || 1 });
    } catch { setError('Your picture could not be opened. You can send the report without one.'); }
  }
  async function send() {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('report', JSON.stringify({
        message: message.trim(), contact: contact.trim() || null, path: `${side}${from?.startsWith('/') ? from : '/app'}`, source: 'web', at: new Date().toISOString(),
        release: `Flavrly Admin app ${APP_VERSION} (${Application.nativeBuildVersion ?? '?'})`,
        device: `${Device.manufacturer ?? ''} ${Device.modelName ?? ''}, ${Platform.OS} ${Device.osVersion ?? ''}`.trim(),
        screen: `${Math.round(width)}x${Math.round(height)} @${PixelRatio.get()}`, pictureNote: picture ? null : 'None was added.',
      }));
      if (picture) form.append('picture', filePart(picture.uri, 'screen.jpg', 'image/jpeg'));
      await api('/api/bug-reports', { form, timeoutMs: 60_000 });
      haptic.done();
      clear();
      setSent(true);
    } catch (e) {
      haptic.refused();
      setError(e instanceof ApiError && !e.status ? 'No connection. Your text is still here, so try again when you are back online.' : saidBy(e));
    } finally { setBusy(false); }
  }

  if (sent) return <Screen title="Report a problem" back><Empty icon="checkmark-circle-outline" title="Thank you. The Flavrly team has your report." action={<Button title="Done" onPress={() => router.back()} />} /></Screen>;
  return (
    <Screen title="Report a problem" sub="Goes to the Flavrly team" back footer={<Button icon="send" title="Send report" busy={busy} disabled={message.trim().length < 3} onPress={() => void send()} />}>
      <Field label="What went wrong?" value={message} onChangeText={setMessage} multiline maxLength={4000} placeholder="What did you do, and what happened?" style={{ minHeight: 130, textAlignVertical: 'top' }} />
      <Card>
        <Txt v="heading">Picture</Txt>
        {picture ? (
          <>
            <Image source={{ uri: picture.uri }} contentFit="contain" accessible accessibilityLabel="The picture that will be sent" style={{ width: '100%', maxHeight: 320, aspectRatio: picture.ratio, borderRadius: radius.md, backgroundColor: c.sunken }} />
            <Button kind="outline" icon="trash-outline" title="Remove" onPress={() => setPicture(null)} />
          </>
        ) : (
          <>
            <Txt color="muted">A screenshot of the problem helps a lot. Take one with your phone, then choose it here.</Txt>
            <Button kind="outline" icon="image-outline" title="Choose a picture" onPress={() => void choose()} />
          </>
        )}
      </Card>
      <Field label="Phone or email, if we may contact you (optional)" value={contact} onChangeText={setContact} maxLength={200} autoCapitalize="none" />
      <Txt v="small" color="muted">We send your text, the picture you chose, your account, your phone model and the app version. Do not send a picture that shows something private.</Txt>
      {error ? <Txt color="danger" accessibilityLiveRegion="polite">{error}</Txt> : null}
    </Screen>
  );
}
