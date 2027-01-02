/**
 * Demand Map — "Where to go now".
 *
 * Shows the live order-pool hotspots on a native map plus a ranked list of
 * branches with open orders, so a rider can pre-position toward demand instead
 * of waiting cold. Pull-to-refresh; clean empty state when the pool is quiet.
 */
import { useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import { LoadError } from '../components/load-error';
import { colors, spacing, radius, font, shadow } from '../lib/theme';
import { dispatch, type HeatmapPoint, type DemandIntensity } from '../lib/api-dispatch';
import { ApiError } from '../lib/api';
import { PlaceSearch } from '../components/place-search';
import { DemandHeatmap } from '../components/demand-heatmap';
import { GuidanceView } from '../components/guidance-view';
import { OfflineMapCard } from '../components/offline-map-card';
import { RouteCard } from '../components/route-card';
import { useFoundPlace } from '../lib/use-found-place';
import { useRiderRoute } from '../lib/use-rider-route';
import { ScreenHeader } from '../components/screen-header';

/** Chip colour treatment for each intensity band. */
const INTENSITY_CHIP: Record<DemandIntensity, { bg: string; fg: string; label: string }> = {
  HIGH: { bg: colors.primarySoft, fg: colors.primaryText, label: 'High' },
  MEDIUM: { bg: colors.warningSoft, fg: colors.warningText, label: 'Medium' },
  LOW: { bg: colors.bg, fg: colors.textMuted, label: 'Low' },
};

function IntensityChip({ intensity }: { intensity: DemandIntensity }) {
  const c = INTENSITY_CHIP[intensity];
  return (
    <View style={[styles.chip, { backgroundColor: c.bg }]}>
      <Text style={[styles.chipText, { color: c.fg }]}>{c.label}</Text>
    </View>
  );
}

function HotspotRow({ point, rank }: { point: HeatmapPoint; rank: number }) {
  return (
    <View style={styles.hotspotRow}>
      <View style={styles.rankBadge}>
        <Text style={styles.rankText}>{rank}</Text>
      </View>
      <View style={styles.hotspotBody}>
        <Text style={styles.hotspotName}>
          {point.name}
        </Text>
        <Text style={styles.hotspotMeta}>
          {point.count} open order{point.count === 1 ? '' : 's'}
        </Text>
      </View>
      <IntensityChip intensity={point.intensity} />
    </View>
  );
}

export default function HeatmapScreen() {
  const [points, setPoints] = useState<HeatmapPoint[]>([]);
  const [totalOpen, setTotalOpen] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rider, setRider] = useState<{ lat: number; lng: number } | null>(null);

  // The way to a searched place, when the rider asks for it.
  const { found, routing, setRouting, pick, mark } = useFoundPlace();
  const goal = routing ? found : null;
  const route = useRiderRoute({
    routeKey: goal ? `place:${goal.lat},${goal.lng}` : null,
    position: rider,
    to: goal,
    fetchRoute: (from) => dispatch.routeTo(from, goal!),
  });

  // The last known position can be hours old, so the real one follows. Never asks for permission here.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { granted } = await Location.getForegroundPermissionsAsync();
      if (!granted) return;
      const show = (p: Location.LocationObject | null) => {
        if (p && !cancelled) setRider({ lat: p.coords.latitude, lng: p.coords.longitude });
      };
      show(await Location.getLastKnownPositionAsync());
      show(await Location.getCurrentPositionAsync({ mayShowUserSettingsDialog: false }));
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await dispatch.heatmap();
      setError(null);
      setPoints(res.points);
      setTotalOpen(res.totalOpen);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load the demand map.');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        await load();
        if (!cancelled) setLoading(false);
      })();
      return () => {
        cancelled = true;
      };
    }, [load])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  if (goal && route.guiding) return <GuidanceView route={route} label={goal.label} target={goal} />;

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScreenHeader title="Demand Map" />

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" accessibilityLabel="Loading" color={colors.primaryText} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.primaryText}
              colors={[colors.primary]}
            />
          }
        >
          <Text style={styles.headline}>Where to go now</Text>
          <Text style={styles.subhead}>
            {totalOpen > 0
              ? `${totalOpen} open order${totalOpen === 1 ? '' : 's'} across ${
                  points.length
                } hotspot${points.length === 1 ? '' : 's'}`
              : error ? '' : 'The order pool is quiet right now'}
          </Text>

          {error && points.length > 0 ? <Text style={styles.errorBanner} accessibilityRole="alert">{error}</Text> : null}

          <View style={styles.searchWrap}>
            <PlaceSearch
              place={found}
              onPlace={pick}
              rider={rider}
              onRoute={rider && !routing ? () => setRouting(true) : undefined}
            />
            {goal ? <RouteCard route={route} label={goal.label} target={goal} /> : null}
          </View>
          <View style={styles.mapWrap}>
            <DemandHeatmap key={rider ? 'located' : 'default'} points={points} rider={rider} found={found} line={route.track?.line} onLongPress={mark} />
          </View>
          <OfflineMapCard rider={rider} />

          {error && points.length === 0 ? (
            <LoadError message={error} onRetry={load} />
          ) : points.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons name="map-outline" size={32} color={colors.textMuted} />
              <Text style={styles.emptyTitle}>No demand yet</Text>
              <Text style={styles.emptyBody}>
                Hotspots appear here the moment restaurants start marking orders
                ready. Pull down to refresh.
              </Text>
            </View>
          ) : (
            <View style={styles.listSection}>
              <Text style={styles.sectionTitle}>Ranked hotspots</Text>
              {points.map((p, i) => (
                <HotspotRow key={`${p.name}-${i}`} point={p} rank={i + 1} />
              ))}
            </View>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  content: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xl,
  },
  headline: {
    fontSize: font.size.xl,
    fontWeight: font.weight.bold,
    color: colors.text,
  },
  subhead: {
    marginTop: 2,
    fontSize: font.size.sm,
    color: colors.textMuted,
  },

  errorBanner: {
    marginTop: spacing.md,
    backgroundColor: colors.dangerSoft,
    color: colors.dangerText,
    fontSize: font.size.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    overflow: 'hidden',
  },

  searchWrap: { marginTop: spacing.md },
  mapWrap: {
    height: 320,
  },

  listSection: { marginTop: spacing.lg, gap: spacing.sm },
  sectionTitle: {
    fontSize: font.size.md,
    fontWeight: font.weight.bold,
    color: colors.text,
    marginBottom: spacing.xs,
  },

  hotspotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    ...shadow.card,
  },
  rankBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankText: {
    fontSize: font.size.sm,
    fontWeight: font.weight.bold,
    color: colors.primaryText,
  },
  hotspotBody: { flex: 1 },
  hotspotName: {
    fontSize: font.size.md,
    fontWeight: font.weight.semibold,
    color: colors.text,
  },
  hotspotMeta: {
    marginTop: 1,
    fontSize: font.size.sm,
    color: colors.textMuted,
  },

  chip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  chipText: {
    fontSize: font.size.xs,
    fontWeight: font.weight.bold,
    letterSpacing: 0.3,
  },

  emptyCard: {
    marginTop: spacing.lg,
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
  },
  emptyTitle: {
    marginTop: spacing.md,
    fontSize: font.size.md,
    fontWeight: font.weight.bold,
    color: colors.text,
  },
  emptyBody: {
    marginTop: spacing.xs,
    fontSize: font.size.sm,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 20,
  },
});
