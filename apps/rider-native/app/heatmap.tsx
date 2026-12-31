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
import { colors, spacing, radius, font, shadow } from '../lib/theme';
import { dispatch, type HeatmapPoint, type DemandIntensity, type FoundPlace } from '../lib/api-dispatch';
import { ApiError } from '../lib/api';
import { PlaceSearch } from '../components/place-search';
import { DemandHeatmap } from '../components/demand-heatmap';
import { ScreenHeader } from '../components/screen-header';

/** Chip colour treatment for each intensity band. */
const INTENSITY_CHIP: Record<DemandIntensity, { bg: string; fg: string; label: string }> = {
  HIGH: { bg: colors.primarySoft, fg: colors.primary, label: 'High' },
  MEDIUM: { bg: '#fdf4e3', fg: colors.warning, label: 'Medium' },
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
        <Text style={styles.hotspotName} numberOfLines={1}>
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
  const [found, setFound] = useState<FoundPlace | null>(null);
  const [rider, setRider] = useState<{ lat: number; lng: number } | null>(null);

  // The last known position is enough to centre the map; never asks for permission here.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { granted } = await Location.getForegroundPermissionsAsync();
      const last = granted ? await Location.getLastKnownPositionAsync() : null;
      if (last && !cancelled) setRider({ lat: last.coords.latitude, lng: last.coords.longitude });
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await dispatch.heatmap();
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

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScreenHeader title="Demand Map" />

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.primary}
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
              : 'The order pool is quiet right now'}
          </Text>

          {error ? <Text style={styles.errorBanner}>{error}</Text> : null}

          <View style={styles.searchWrap}>
            <PlaceSearch place={found} onPlace={setFound} rider={rider} />
          </View>
          <View style={styles.mapWrap}>
            <DemandHeatmap key={rider ? 'located' : 'default'} points={points} rider={rider} found={found} />
          </View>

          {points.length === 0 ? (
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
    color: colors.danger,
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
    color: colors.primary,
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
