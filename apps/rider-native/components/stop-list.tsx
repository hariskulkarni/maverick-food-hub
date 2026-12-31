/**
 * All stops of a rider with several orders, in the order the server suggests. Any
 * stop can be opened: the rider decides. Shows nothing until the server has answered.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, font, radius, spacing } from '../lib/theme';
import type { Assignment } from '../lib/api';
import { dispatch } from '../lib/api-dispatch';
import type { LatLng } from '../lib/geo';
import type { StopPlan } from '../lib/route';

const REFRESH_MS = 60_000;

export function StopList({ assignments, rider }: { assignments: Assignment[]; rider: LatLng | null }) {
  const router = useRouter();
  const [plan, setPlan] = useState<StopPlan | null>(null);
  const riderRef = useRef(rider);
  useEffect(() => {
    riderRef.current = rider;
  }, [rider]);

  const located = !!rider;
  const jobs = assignments.map((a) => `${a.id}:${a.status}`).join();
  useFocusEffect(
    useCallback(() => {
      if (!located || !jobs) return;
      let live = true;
      const load = () => {
        if (!riderRef.current) return;
        dispatch.stops(riderRef.current).then(
          (p) => {
            if (live) setPlan(p);
          },
          () => {} // Keep the last list: the orders below can be opened too.
        );
      };
      load();
      const t = setInterval(load, REFRESH_MS);
      return () => {
        live = false;
        clearInterval(t);
      };
    }, [located, jobs])
  );

  // Without a signal the last list may hold stops that are already done.
  const stops = (plan?.stops ?? []).filter((s) => {
    const a = assignments.find((x) => x.id === s.assignmentId);
    return a && !(s.type === 'pickup' && a.status === 'PICKED_UP');
  });
  if (!plan || stops.length === 0) return null;
  // An order without a pin, or newer than the list, must not be forgotten.
  const missing = assignments.some(
    (a) =>
      (a.status === 'ACCEPTED' || a.status === 'PICKED_UP') &&
      !stops.some((s) => s.assignmentId === a.id && s.type === 'drop')
  );

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>YOUR STOPS, BEST ORDER</Text>
      {stops.map((s, i) => (
        <Pressable
          key={`${s.assignmentId}-${s.type}`}
          style={({ pressed }) => [styles.stop, i === 0 && styles.first, pressed && styles.pressed]}
          onPress={() => router.push({ pathname: '/delivery/[id]', params: { id: s.assignmentId } })}
          accessibilityRole="button"
          accessibilityLabel={`Stop ${i + 1}, ${s.type === 'pickup' ? 'pick up' : 'drop'}, ${s.label}, order ${s.orderNumber}, about ${Math.round(s.etaMin)} minutes`}
        >
          <View style={[styles.number, { backgroundColor: s.type === 'pickup' ? colors.primary : colors.success }]}>
            <Text style={styles.numberText}>{i + 1}</Text>
          </View>
          <View style={styles.flex}>
            <Text style={styles.kind}>
              {s.type === 'pickup' ? 'PICK UP' : 'DROP'} · {s.orderNumber}
            </Text>
            <Text style={styles.label} numberOfLines={2}>
              {s.label}
            </Text>
          </View>
          <Text style={styles.eta}>~{Math.round(s.etaMin)} min</Text>
          <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
        </Pressable>
      ))}
      <Text style={styles.note}>
        You can open any stop first.{plan.source === 'estimate' ? ' Times are estimates.' : ''}
      </Text>
      {missing ? (
        <Text style={styles.warning}>One of your orders is not complete in this list. See the orders below.</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { gap: spacing.sm, marginBottom: spacing.md },
  title: { fontSize: font.size.xs, fontWeight: font.weight.bold, color: colors.textMuted, letterSpacing: 1 },
  stop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 68,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  first: { borderWidth: 2, borderColor: colors.primary },
  pressed: { backgroundColor: colors.primarySoft },
  number: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  numberText: { color: colors.white, fontSize: font.size.md, fontWeight: font.weight.bold },
  kind: { fontSize: font.size.xs, fontWeight: font.weight.bold, color: colors.textMuted },
  label: { fontSize: font.size.md, fontWeight: font.weight.semibold, color: colors.text },
  eta: { fontSize: font.size.md, fontWeight: font.weight.bold, color: colors.text },
  warning: { fontSize: font.size.sm, fontWeight: font.weight.semibold, color: colors.text },
  note: { fontSize: font.size.sm, color: colors.textMuted },
});
