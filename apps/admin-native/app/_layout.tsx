import { useEffect } from 'react';
import { View } from 'react-native';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';
import { useFonts } from 'expo-font';
import { useNetInfo } from '@react-native-community/netinfo';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaInsetsContext, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { PlusJakartaSans_400Regular } from '@expo-google-fonts/plus-jakarta-sans/400Regular';
import { PlusJakartaSans_500Medium } from '@expo-google-fonts/plus-jakarta-sans/500Medium';
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold';
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold';
import { AlertsHost } from '@/components/alerts/host';
import { Button, FeedbackProvider, Txt } from '@/components/ui';
import { FullPage, LockGate, UpdateGate } from '@/components/shell/gates';
import { useGo } from '@/components/shell/go';
import { lockOn, useLock, useUnlocked } from '@/lib/app-lock';
import { useLang } from '@/lib/i18n';
import { clearLink, screenFor, useWaitingLink } from '@/lib/open-link';
import { isPlatform, SessionProvider, useSession, useStartError } from '@/lib/session';
import { space, useTheme } from '@/lib/theme';

void SplashScreen.preventAutoHideAsync().catch(() => {});

export { ErrorBoundary } from '@/components/shell/gates';

/** Opens what a notification or a link asked for, once somebody is signed in and the app is open. */
function LinkOpener() {
  const { me } = useSession();
  const go = useGo();
  const link = useWaitingLink();
  const unlocked = useUnlocked();
  const lock = useLock();
  const open = unlocked || !lockOn(lock);
  useEffect(() => {
    if (!link || !me || !open) return;
    const screen = screenFor(link, me);
    clearLink();
    if (screen) go(screen);
  }, [link, me, open, go]);
  return null;
}

const SIGN_IN = '(auth)/sign-in';
function Screens() {
  const { c } = useTheme();
  const { me } = useSession();
  return (
    <>
      <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right', contentStyle: { backgroundColor: c.bg } }}>
        <Stack.Screen name="index" options={{ animation: 'fade' }} />
        {/* Without redirectTo the screen stays empty when somebody signs out. */}
        <Stack.Protected guard={!me} redirectTo={isPlatform(me) ? 'p' : 'r'}><Stack.Screen name="(auth)/sign-in" options={{ animation: 'fade' }} /></Stack.Protected>
        <Stack.Protected guard={!!me && !isPlatform(me)} redirectTo={me ? 'p' : SIGN_IN}><Stack.Screen name="r" options={{ animation: 'fade' }} /></Stack.Protected>
        <Stack.Protected guard={isPlatform(me)} redirectTo={me ? 'r' : SIGN_IN}><Stack.Screen name="p" options={{ animation: 'fade' }} /></Stack.Protected>
        <Stack.Protected guard={!!me} redirectTo={SIGN_IN}><Stack.Screen name="alerts" /></Stack.Protected>
      </Stack>
      <LinkOpener />
    </>
  );
}

function Shell() {
  const { c, isDark } = useTheme();
  const { ready, reload } = useSession();
  const startError = useStartError();
  const inset = useSafeAreaInsets();
  const offline = useNetInfo().isConnected === false;
  const base = isDark ? DarkTheme : DefaultTheme;

  useEffect(() => { void SystemUI.setBackgroundColorAsync(c.bg).catch(() => {}); }, [c.bg]);
  const started = ready || !!startError;
  useEffect(() => { if (started) void SplashScreen.hideAsync().catch(() => {}); }, [started]);

  return (
    <ThemeProvider value={{ ...base, colors: { ...base.colors, background: c.bg, card: c.card, text: c.text, border: c.border, primary: c.primary } }}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={{ flex: 1, backgroundColor: c.bg, paddingLeft: inset.left, paddingRight: inset.right }}>
        {offline && (
          <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, backgroundColor: c.warningSoft, paddingTop: inset.top + space.xs, paddingBottom: space.xs, paddingHorizontal: space.lg }}>
            <Ionicons name="cloud-offline-outline" size={16} color={c.warning} />
            <Txt v="small" color="warning">No internet. New orders do not arrive here.</Txt>
          </View>
        )}
        <SafeAreaInsetsContext.Provider value={{ ...inset, left: 0, right: 0, top: offline ? 0 : inset.top }}>
          <FeedbackProvider>
            <UpdateGate>
              {startError ? (
                <FullPage icon="cloud-offline-outline" title={startError.offline ? 'No connection' : 'Flavrly does not answer'} body={startError.message}>
                  <Button title="Try again" icon="refresh" onPress={() => void reload()} />
                </FullPage>
              ) : ready ? <LockGate><Screens /></LockGate> : null}
            </UpdateGate>
          </FeedbackProvider>
        </SafeAreaInsetsContext.Provider>
      </View>
    </ThemeProvider>
  );
}

export default function RootLayout() {
  const lang = useLang();
  const [fonts, fontError] = useFonts({ ...Ionicons.font, PlusJakartaSans_400Regular, PlusJakartaSans_500Medium, PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold });
  if (!fonts && !fontError) return null; // the splash picture is still there
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <SessionProvider>
          <AlertsHost />
          {/* Another language: draw every screen again. */}
          <Shell key={lang} />
        </SessionProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
