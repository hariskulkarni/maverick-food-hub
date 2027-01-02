/** Shown instead of a screen's content when nothing could be loaded, so a lost signal never looks like "₹0" or "nothing here". */
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { colors, font, radius, spacing, TOUCH } from '../lib/theme';

export function LoadError({ message, onRetry }: { message: string | null; onRetry: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);

  async function retry() {
    setBusy(true);
    await onRetry();
    setBusy(false);
  }

  return (
    <View style={styles.wrap}>
      <Ionicons name="cloud-offline-outline" size={40} color={colors.textMuted} />
      <Text style={styles.text} accessibilityRole="alert">{message}</Text>
      <Pressable
        style={styles.button}
        onPress={retry}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel="Try again"
        accessibilityState={{ busy }}
      >
        {busy ? <ActivityIndicator color={colors.primaryText} /> : <Text style={styles.buttonText}>Try again</Text>}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  text: { fontSize: font.size.sm, color: colors.textMuted, textAlign: 'center', lineHeight: 20 },
  button: {
    minWidth: 140, minHeight: TOUCH, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm,
    alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: colors.primary,
  },
  buttonText: { fontSize: font.size.md, fontWeight: font.weight.semibold, color: colors.primaryText },
});
