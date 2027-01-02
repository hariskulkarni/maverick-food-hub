/** What may stand in front of the screens: no connection at the start, a broken screen, an update. */
import { useEffect, useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { Ionicons } from '@expo/vector-icons';
import { Button, IconButton, Txt, useFeedback, type IconName } from '@/components/ui';
import { openDownload, useAppUpdate } from '@/lib/app-update';
import { space, useTheme } from '@/lib/theme';

/** One calm message in the middle of the screen. */
export function FullPage({ icon, title, body, children }: { icon: IconName; title: string; body?: string; children?: ReactNode }) {
  const { c } = useTheme();
  const inset = useSafeAreaInsets();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.bg }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: space.xl, paddingTop: inset.top + space.xl, paddingBottom: inset.bottom + space.xl }}>
      <View style={{ width: '100%', maxWidth: 420, gap: space.md, alignItems: 'center' }}>
        <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={icon} size={38} color={c.onPrimarySoft} /></View>
        <Txt v="title" accessibilityRole="header" style={{ textAlign: 'center' }}>{title}</Txt>
        {body ? <Txt color="muted" style={{ textAlign: 'center' }}>{body}</Txt> : null}
        <View style={{ alignSelf: 'stretch', gap: space.sm, marginTop: space.md }}>{children}</View>
      </View>
    </ScrollView>
  );
}

/** Instead of an empty screen when something in a screen breaks. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => { console.error(error.stack); }, [error]); // where it broke: React logs only the component
  useEffect(() => { void SplashScreen.hideAsync().catch(() => {}); }, []);
  return (
    <SafeAreaProvider>
      <FullPage icon="alert-circle-outline" title="Something went wrong" body="This screen stopped. Check whether your last change went through before you repeat it. If this comes back, tell the Flavrly team what you did.">
        <Button title="Try again" icon="refresh" onPress={() => void retry()} />
        <Button kind="outline" title="Go to the first screen" icon="home-outline" onPress={() => { router.replace('/'); void retry(); }} />
      </FullPage>
    </SafeAreaProvider>
  );
}

const size = (n: number | null) => (n ? ` (${(n / 1048576).toFixed(0)} MB)` : '');

export function UpdateGate({ children }: { children: ReactNode }) {
  const { latest, required, offer, dismiss } = useAppUpdate();
  const { toast } = useFeedback();
  const { c } = useTheme();
  const inset = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try { if (!(await openDownload())) toast('The download address is not from Flavrly, so it was not opened. Tell the Flavrly team.', 'danger'); } catch { toast('The download did not open. Check the internet and try again.', 'danger'); } finally { setBusy(false); }
  };
  if (required && latest) {
    return (
      <FullPage icon="cloud-download-outline" title="Update required" body="This version no longer works with Flavrly. Download the new one, then tap the file and choose Install. You stay signed in.">
        {latest.releaseNotes ? <Txt v="small" color="muted" translate="no" style={{ textAlign: 'center' }}>{latest.releaseNotes}</Txt> : null}
        <Button title={`Download version ${latest.versionName}${size(latest.fileSize)}`} icon="download" onPress={() => void download()} busy={busy} />
      </FullPage>
    );
  }
  return (
    <>
      {children}
      {/* Below the screens, not over them: an order must never lie under an advertisement. */}
      {offer && latest ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: space.sm, backgroundColor: c.primarySoft, paddingHorizontal: space.md, paddingBottom: inset.bottom }}>
          <Txt v="strong" color="onPrimarySoft" style={{ flexGrow: 1 }}>{`New version ${latest.versionName}`}</Txt>
          <Button title="Download" kind="plain" icon="download" onPress={() => void download()} busy={busy} />
          <IconButton icon="close" label="Not now" onPress={dismiss} />
        </View>
      ) : null}
    </>
  );
}
