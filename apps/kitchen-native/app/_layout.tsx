import { useEffect } from 'react';
import { Appearance, View } from 'react-native';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';
import { useFonts } from 'expo-font';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaInsetsContext, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { PlusJakartaSans_500Medium } from '@expo-google-fonts/plus-jakarta-sans/500Medium';
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold';
import { Button, FeedbackProvider } from '@/components/ui';
import { FullPage, UpdateGate } from '@/components/shell/gates';
import { useLang } from '@/lib/i18n';
import { useTabletTheme } from '@/lib/prefs';
import { SessionProvider, useSession, useStartError } from '@/lib/session';
import { useTheme } from '@/lib/theme';

void SplashScreen.preventAutoHideAsync().catch(() => {});

export { ErrorBoundary } from '@/components/shell/gates';

function Screens() {
  const { c } = useTheme();
  const { me } = useSession();
  return (
    <Stack screenOptions={{ headerShown: false, animation: 'fade', contentStyle: { backgroundColor: c.bg } }}>
      <Stack.Screen name="index" />
      {/* Without redirectTo the screen stays empty when somebody signs out. */}
      <Stack.Protected guard={!me} redirectTo="(kitchen)"><Stack.Screen name="(auth)/sign-in" /></Stack.Protected>
      <Stack.Protected guard={!!me} redirectTo="(auth)/sign-in"><Stack.Screen name="(kitchen)" /></Stack.Protected>
    </Stack>
  );
}

function Shell() {
  const { c, isDark } = useTheme();
  const { ready, reload } = useSession();
  const startError = useStartError();
  const inset = useSafeAreaInsets();
  const theme = useTabletTheme();
  const base = isDark ? DarkTheme : DefaultTheme;

  useEffect(() => { Appearance.setColorScheme(theme === 'device' ? 'auto' : theme); }, [theme]);
  useEffect(() => { void SystemUI.setBackgroundColorAsync(c.bg).catch(() => {}); }, [c.bg]);
  const started = ready || !!startError;
  useEffect(() => { if (started) void SplashScreen.hideAsync().catch(() => {}); }, [started]);

  return (
    <ThemeProvider value={{ ...base, colors: { ...base.colors, background: c.bg, card: c.card, text: c.text, border: c.border, primary: c.primary } }}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={{ flex: 1, backgroundColor: c.bg, paddingLeft: inset.left, paddingRight: inset.right }}>
        <SafeAreaInsetsContext.Provider value={{ ...inset, left: 0, right: 0 }}>
          <FeedbackProvider>
            <UpdateGate>
              {startError ? (
                <FullPage icon="cloud-offline-outline" title={startError.offline ? 'No connection' : 'Flavrly does not answer'} body="New orders do not arrive here now. This tablet tries again by itself every 10 seconds.">
                  <Button title="Try again" icon="refresh" onPress={() => void reload()} />
                </FullPage>
              ) : ready ? <Screens /> : null}
            </UpdateGate>
          </FeedbackProvider>
        </SafeAreaInsetsContext.Provider>
      </View>
    </ThemeProvider>
  );
}

export default function RootLayout() {
  const lang = useLang();
  const [fonts, fontError] = useFonts({ ...Ionicons.font, PlusJakartaSans_500Medium, PlusJakartaSans_700Bold });
  if (!fonts && !fontError) return null; // the splash picture is still there
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <SessionProvider>
          {/* Another language: draw every screen again. */}
          <Shell key={lang} />
        </SessionProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
