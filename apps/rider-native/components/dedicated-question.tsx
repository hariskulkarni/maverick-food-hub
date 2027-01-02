/** A restaurant asks a fleet rider to ride only for it. Only a yes changes anything. As on the website (rider portal, Home). */
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { api, ApiError, type RiderMe } from '../lib/api';
import { colors, font, radius, spacing, TOUCH } from '../lib/theme';

export function DedicatedQuestion({ restaurant, onDone }: { restaurant: NonNullable<RiderMe['dedicatedAskedBy']>; onDone: () => Promise<void> }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function answer(accept: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      await api.answerDedicated(restaurant.id, accept);
      Alert.alert('Saved', accept ? 'You now ride only for this restaurant.' : 'Nothing changes for you.');
      await onDone();
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      if (status === 0) Alert.alert('No answer from Flavrly', 'Check your connection, then look here again.');
      else if (accept && status === 409) {
        // Flavrly's cash first, or the question is no longer open; the server says which.
        Alert.alert('Not saved', (e as ApiError).message, [
          { text: 'Close', style: 'cancel' },
          { text: 'See my cash', onPress: () => router.push('/cod-tracker') },
        ]);
      } else Alert.alert('Not saved', (e as ApiError).message);
      await onDone();
    } finally {
      setBusy(false);
    }
  }

  const askFirst = () =>
    Alert.alert('Ride only for this restaurant?', 'You will no longer get orders from other restaurants.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Accept', onPress: () => void answer(true) },
    ]);

  return (
    <View style={styles.card}>
      <Text style={styles.title} accessibilityRole="header">Ride for one restaurant only?</Text>
      <Text translate="no" style={styles.name}>{restaurant.name}</Text>
      <Text style={styles.body}>This restaurant asks you to ride only for them.</Text>
      <Text style={styles.body}>If you accept, you get orders only from this restaurant or its group, and you hand cash from customers to the restaurant. You may say no. Nothing changes until you accept.</Text>
      {!restaurant.ordersToOwnRiders ? (
        <Text style={styles.warning}>Right now this restaurant sends its orders to Flavrly fleet riders, not to its own riders. If you accept, you may get no orders until the restaurant changes this setting. Ask the restaurant first.</Text>
      ) : null}
      {busy ? (
        <ActivityIndicator style={styles.busy} color={colors.primaryText} />
      ) : (
        <View style={styles.row}>
          <Pressable style={({ pressed }) => [styles.button, pressed && styles.pressed]} onPress={() => void answer(false)} accessibilityRole="button">
            <Text style={styles.no}>No, thank you</Text>
          </Pressable>
          <Pressable style={({ pressed }) => [styles.button, styles.yes, pressed && styles.yesPressed]} onPress={askFirst} accessibilityRole="button">
            <Text style={styles.yesText}>Accept</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: spacing.md, padding: spacing.md, gap: spacing.sm, borderRadius: radius.md, borderWidth: 1, borderColor: colors.primaryText, backgroundColor: colors.card },
  title: { fontSize: font.size.md, fontWeight: font.weight.bold, color: colors.text },
  name: { fontSize: font.size.lg, fontWeight: font.weight.bold, color: colors.primaryText },
  body: { fontSize: font.size.sm, color: colors.text, lineHeight: 20 },
  warning: { padding: spacing.sm, borderRadius: radius.sm, backgroundColor: colors.warningSoft, color: colors.warningText, fontSize: font.size.sm, lineHeight: 20 },
  busy: { minHeight: TOUCH },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  button: { flexGrow: 1, minHeight: TOUCH, padding: spacing.sm, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: colors.primarySoft },
  yes: { borderColor: colors.primary, backgroundColor: colors.primary },
  yesPressed: { backgroundColor: colors.primaryDark },
  no: { fontSize: font.size.md, fontWeight: font.weight.semibold, color: colors.text },
  yesText: { fontSize: font.size.md, fontWeight: font.weight.bold, color: colors.white },
});
