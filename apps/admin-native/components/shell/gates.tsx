/** What may stand in front of the screens: no connection at the start, the app lock, an update. */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AppState, Modal, ScrollView, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, IconButton, Txt, useFeedback, type IconName } from '@/components/ui';
import { askOwner, lockSupported, setUnlocked, useLockWanted, useUnlocked } from '@/lib/app-lock';
import { openDownload, useAppUpdate } from '@/lib/app-update';
import { useSession } from '@/lib/session';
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
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  useEffect(() => { void SplashScreen.hideAsync().catch(() => {}); }, []);
  return (
    <SafeAreaProvider>
      <FullPage icon="alert-circle-outline" title="Something went wrong" body="This screen stopped. Check whether your last change went through before you repeat it. If this comes back, tell the Flavrly team what you did.">
        <Button title="Try again" icon="refresh" onPress={() => void retry()} />
      </FullPage>
    </SafeAreaProvider>
  );
}

function LockScreen() {
  const { me, signOut } = useSession();
  const open = useCallback(async () => {
    // A phone whose screen lock was taken away has nothing to ask; taking it away needed the PIN.
    if (!(await lockSupported()) || (await askOwner())) setUnlocked(true);
  }, []);
  useEffect(() => {
    if (AppState.currentState === 'active') void open();
  }, [open]);
  return (
    <FullPage icon="lock-closed" title="Flavrly Admin is locked" body="Use your fingerprint, your face or the PIN of this phone.">
      {me?.email ? <Txt v="small" color="muted" translate="no" style={{ textAlign: 'center' }}>{me.email}</Txt> : null}
      <Button title="Unlock" icon="finger-print" onPress={() => void open()} />
      <Button title="Sign out" kind="plain" onPress={() => void signOut()} />
    </FullPage>
  );
}

export function LockGate({ children }: { children: ReactNode }) {
  const { me } = useSession();
  const wanted = useLockWanted();
  const unlocked = useUnlocked();
  const locked = !!me && wanted && !unlocked;
  // Before the first unlock no screen is drawn at all. Later they keep their place, under a window of its own: a sheet
  // that is open is a window too, and an ordinary view would lie below it.
  const [opened, setOpened] = useState(false);
  if (!locked && !opened) setOpened(true);
  if (!me && opened) setOpened(false);
  if (locked && !opened) return <LockScreen />;
  return (
    <>
      {children}
      <Modal visible={locked} animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => {}}><LockScreen /></Modal>
    </>
  );
}

const size = (n: number | null) => (n ? ` (${(n / 1048576).toFixed(0)} MB)` : '');

export function UpdateGate({ children }: { children: ReactNode }) {
  const { latest, required, offer, dismiss } = useAppUpdate();
  const { toast } = useFeedback();
  const inset = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try { await openDownload(); } catch { toast('The download did not open. Check the internet and try again.', 'danger'); } finally { setBusy(false); }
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
      {offer && latest ? (
        <View pointerEvents="box-none" style={{ position: 'absolute', left: space.md, right: space.md, top: inset.top + space.sm, alignItems: 'center' }}>
          <Card style={{ width: '100%', maxWidth: 560, elevation: 6, paddingVertical: space.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <View style={{ flex: 1 }}>
                <Txt v="strong">{`New version ${latest.versionName}`}</Txt>
                {latest.releaseNotes ? <Txt v="small" color="muted" translate="no" numberOfLines={2}>{latest.releaseNotes}</Txt> : null}
              </View>
              <Button title="Download" kind="soft" onPress={() => void download()} busy={busy} style={{ minHeight: 48 }} />
              <IconButton icon="close" label="Not now" onPress={dismiss} />
            </View>
          </Card>
        </View>
      ) : null}
    </>
  );
}
