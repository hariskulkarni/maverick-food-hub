/** For people without an approved rider account: apply on the website, or look up an application. */
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { API_BASE } from '../lib/api';
import { colors, font, radius, spacing, TOUCH } from '../lib/theme';

export function ApplyButton({ label = 'New rider? Apply' }: { label?: string }) {
  return (
    <Pressable
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      onPress={() => void Linking.openURL(`${API_BASE}/signup/rider`).catch(() => {})}
      accessibilityRole="link"
    >
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

export function RiderApply({ phone }: { phone?: string }) {
  const router = useRouter();
  return (
    <View style={styles.row}>
      <ApplyButton />
      <Pressable
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        onPress={() => router.push({ pathname: '/application', params: { phone: phone ?? '' } })}
        accessibilityRole="button"
      >
        <Text style={styles.text}>Check my application</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  button: {
    flexGrow: 1,
    minHeight: TOUCH,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primaryText,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { backgroundColor: colors.primarySoft },
  text: { fontSize: font.size.md, fontWeight: font.weight.semibold, color: colors.primaryText, textAlign: 'center' },
});
