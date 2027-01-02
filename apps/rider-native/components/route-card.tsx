/**
 * Distance and time to the next stop, with the two ways to get there. Google Maps
 * comes first until our own guidance has been tested on the road.
 */
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, font, radius, spacing } from '../lib/theme';
import { distanceText } from '../lib/guidance';
import { canNavigate, openNavigation, type NavTarget } from '../lib/maps-nav';
import type { useRiderRoute } from '../lib/use-rider-route';

export function GoogleMapsButton({ target }: { target: NavTarget }) {
  const off = !canNavigate(target);
  return (
    <Pressable
      style={({ pressed }) => [styles.google, pressed && styles.googlePressed, off && styles.off]}
      disabled={off}
      onPress={() => {
        void openNavigation(target).then((ok) => {
          if (!ok) Alert.alert('Could not open maps', 'Install Google Maps or another maps app and try again.');
        });
      }}
      accessibilityRole="button"
      accessibilityHint="Opens Google Maps with directions"
    >
      <Ionicons name="navigate" size={22} color={colors.white} />
      <Text style={styles.googleText}>Open in Google Maps</Text>
    </Pressable>
  );
}

/** Shown once the rider is at the stop, by a straight line to the pin. */
export function AtStopNote({ metres }: { metres: number }) {
  return (
    <View style={styles.atStop} accessibilityLiveRegion="polite">
      <Ionicons name="flag" size={22} color={colors.successText} />
      <View style={styles.flex}>
        <View style={styles.atStopRow}>
          <Text style={styles.eta}>You are near the pin</Text>
          <Text style={styles.eta}>{distanceText(metres)}</Text>
        </View>
        <Text style={styles.note}>Not the right place? Check the written address, or call.</Text>
      </View>
    </View>
  );
}

export function RouteCard({
  route,
  label,
  target,
}: {
  route: ReturnType<typeof useRiderRoute>;
  /** "pickup", "customer" or the name of a place. */
  label: string;
  target: NavTarget;
}) {
  const { eta, track, failed, atStopM, onward } = route;
  return (
    <View style={styles.card}>
      {atStopM != null ? (
        <AtStopNote metres={atStopM} />
      ) : eta ? (
        <View style={styles.row}>
          <Ionicons name="navigate-circle" size={24} color={colors.primaryText} />
          <View style={styles.flex}>
            <Text style={styles.eta}>
              {eta.estimate ? 'About ' : ''}
              {distanceText(eta.km * 1000)} · {eta.min} min to {label}
            </Text>
            {eta.estimate ? <Text style={styles.note}>Estimate. The road route is not available now.</Text> : null}
            {failed && track ? <Text style={styles.note}>No new route now. This is the last one.</Text> : null}
          </View>
        </View>
      ) : null}
      {onward ? (
        <Text style={styles.onward}>
          Then {onward.estimate ? 'about ' : ''}{distanceText(onward.km * 1000)} to the customer
        </Text>
      ) : null}
      <GoogleMapsButton target={target} />
      {track && track.steps.length > 0 && route.rider ? (
        <Pressable
          style={({ pressed }) => [styles.start, pressed && styles.startPressed]}
          onPress={() => route.setGuiding(true)}
          accessibilityRole="button"
        >
          <Ionicons name="volume-high" size={20} color={colors.primaryText} />
          <Text style={styles.startText}>Directions in this app (new)</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { gap: spacing.sm, marginBottom: spacing.md },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
  },
  eta: { fontSize: font.size.md, fontWeight: font.weight.bold, color: colors.text },
  note: { marginTop: 2, fontSize: font.size.sm, color: colors.text },
  onward: { fontSize: font.size.md, color: colors.text },
  atStop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.successSoft,
  },
  atStopRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  google: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: 60,
    borderRadius: radius.md,
    backgroundColor: colors.primaryDark,
  },
  googlePressed: { backgroundColor: colors.primary },
  googleText: { color: colors.white, fontSize: font.size.lg, fontWeight: font.weight.bold },
  off: { opacity: 0.5 },
  start: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: 52,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.card,
  },
  startPressed: { backgroundColor: colors.primarySoft },
  startText: { color: colors.onPrimarySoft, fontSize: font.size.md, fontWeight: font.weight.semibold },
});
