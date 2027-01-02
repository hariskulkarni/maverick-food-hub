/**
 * The rider agreement about location and phone status. The text comes from the server, so it is
 * written in one place; the last copy stays on the phone. The server lets nobody go online without it
 * (POST /api/rider/online), so this screen says so and offers only Close, never "Not now".
 */
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '../components/screen-header';
import { loadAgreement } from '../lib/agreement';
import { api, API_BASE, ApiError, type RiderAgreement } from '../lib/api';
import { getLang } from '../lib/i18n';
import { IST } from '../lib/ist';
import { colors, font, radius, shadow, spacing } from '../lib/theme';

export default function AgreementScreen() {
  const router = useRouter();
  const [agreement, setAgreement] = useState<RiderAgreement | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading) return;
    let live = true;
    void loadAgreement().then((a) => {
      if (!live) return;
      setAgreement(a);
      setLoading(false);
    });
    return () => {
      live = false;
    };
  }, [loading]);

  async function accept() {
    if (!agreement || busy) return;
    setBusy(true);
    try {
      await api.recordConsent('agreement', agreement.version);
      router.back();
    } catch (e) {
      // 409: the text has changed since this copy was loaded.
      if (e instanceof ApiError && e.status === 409) setAgreement(await loadAgreement());
      Alert.alert('Not saved', e instanceof ApiError ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const text = agreement?.text[getLang()];
  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScreenHeader title="Rider agreement" />
      {loading ? (
        <ActivityIndicator style={styles.flex} size="large" color={colors.primaryText} />
      ) : text ? (
        <ScrollView style={styles.flex} contentContainerStyle={styles.scroll}>
          <Text translate="no" style={styles.heading}>{text.title}</Text>
          <Text translate="no" style={styles.body}>{text.intro}</Text>
          {text.sections.map((s) => (
            <View key={s.title} style={styles.card}>
              <Text translate="no" style={styles.title}>{s.title}</Text>
              {s.points.map((p) => (
                <Text translate="no" key={p} style={styles.body}>• {p}</Text>
              ))}
            </View>
          ))}
        </ScrollView>
      ) : (
        <View style={[styles.flex, styles.center]}>
          <Text style={styles.body}>Could not load the agreement. You can read it on the Flavrly website.</Text>
          <Pressable style={styles.secondary} onPress={() => setLoading(true)} accessibilityRole="button">
            <Text style={styles.link}>Try again</Text>
          </Pressable>
          <Pressable
            style={styles.secondary}
            onPress={() => void Linking.openURL(`${API_BASE}/rider/agreement`).catch(() => {})}
            accessibilityRole="link"
          >
            <Text style={styles.link}>Open the website</Text>
          </Pressable>
        </View>
      )}
      <View style={styles.actions}>
        {text && !agreement?.accepted ? (
          <Text style={styles.note}>You can go online after you accept. You can finish an order that you already have.</Text>
        ) : null}
        {text && agreement?.accepted ? (
          <Text style={styles.body}>
            {agreement.acceptedAt
              ? `You accepted this on ${new Date(agreement.acceptedAt).toLocaleDateString('en-IN', { timeZone: IST, day: 'numeric', month: 'short', year: 'numeric' })}.`
              : 'You accepted this.'}
          </Text>
        ) : text ? (
          <Pressable style={styles.primary} onPress={() => void accept()} disabled={busy} accessibilityRole="button">
            {busy ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text translate="no" style={styles.primaryText}>{text.accept}</Text>
            )}
          </Pressable>
        ) : null}
        <Pressable style={styles.secondary} onPress={() => router.back()} accessibilityRole="button">
          <Text style={styles.secondaryText}>Close</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', padding: spacing.lg, gap: spacing.md },
  scroll: { padding: spacing.md, gap: spacing.md },
  heading: { fontSize: font.size.lg, fontWeight: font.weight.bold, color: colors.text },
  card: { backgroundColor: colors.card, borderRadius: radius.md, padding: spacing.md, gap: spacing.sm, ...shadow.card },
  title: { fontSize: font.size.md, fontWeight: font.weight.semibold, color: colors.text },
  body: { fontSize: font.size.sm, color: colors.text, lineHeight: 21 },
  note: { fontSize: font.size.sm, color: colors.textMuted, lineHeight: 20, textAlign: 'center' },
  link: { fontSize: font.size.md, fontWeight: font.weight.semibold, color: colors.primaryText },
  actions: { padding: spacing.md, gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  primary: { minHeight: 52, borderRadius: radius.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', padding: spacing.sm },
  primaryText: { fontSize: font.size.md, fontWeight: font.weight.bold, color: colors.white, textAlign: 'center' },
  secondary: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { fontSize: font.size.md, fontWeight: font.weight.semibold, color: colors.textMuted },
});
