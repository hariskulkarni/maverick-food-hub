/**
 * Demand heatmap — plots the live order-pool hotspots on the map.
 *
 * Each demand point (a pickup branch with open orders) is a tinted circle whose size
 * and colour follow its intensity, with its name and open-order count, and a legend
 * explains the colours.
 */
import { useEffect, useRef, useState } from 'react';
import { Camera, GeoJSONSource, Layer, NativeUserLocation, type CameraRef } from '@maplibre/maplibre-react-native';
import { View, Text, StyleSheet } from 'react-native';
import { colors, radius, spacing, font, shadow } from '../lib/theme';
import type { HeatmapPoint, DemandIntensity, FoundPlace } from '../lib/api-dispatch';
import type { LatLng } from '../lib/geo';
import { boundsOf } from '../lib/map-core';
import { BaseMap, Pin, RouteLine } from './base-map';

const PADDING = { top: 40, right: 40, bottom: 40, left: 40 };

/** Guntur, the same starting point as the web maps. */
const DEFAULT_CENTRE = { lat: 16.3067, lng: 80.4365 };

/** The map is light in both themes, so these colours are too. Per-intensity visual treatment — colour and circle radius (m). */
const INTENSITY_STYLE: Record<
  DemandIntensity,
  { color: string; radiusM: number; label: string }
> = {
  HIGH: {
    color: colors.primary,
    radiusM: 900,
    label: 'High demand',
  },
  MEDIUM: {
    color: colors.warning,
    radiusM: 650,
    label: 'Medium demand',
  },
  LOW: {
    color: '#705a65',
    radiusM: 420,
    label: 'Low demand',
  },
};

/** Pixels for a radius in metres, at zoom 0 and at zoom 22. In between, the size doubles with every zoom level. */
function circleSize(p: HeatmapPoint): { r0: number; r22: number } {
  const r0 = INTENSITY_STYLE[p.intensity].radiusM / (78_271.5 * Math.cos((p.lat * Math.PI) / 180));
  return { r0, r22: r0 * 2 ** 22 };
}

export function DemandHeatmap({
  points,
  rider,
  found = null,
  line = null,
  onLongPress,
}: {
  points: HeatmapPoint[];
  rider?: LatLng | null;
  /** A place the rider searched for. */
  found?: FoundPlace | null;
  /** Road line to that place. */
  line?: LatLng[] | null;
  /** The rider pressed and held a point. */
  onLongPress?: (p: LatLng) => void;
}) {
  const camera = useRef<CameraRef>(null);
  const [initialView] = useState(() => ({
    bounds: boundsOf(points.length || rider ? [...points, ...(rider ? [rider] : [])] : [DEFAULT_CENTRE], 0.04)!,
    padding: PADDING,
  }));

  // Show a searched place as soon as it is found, and the whole way once there is a route.
  useEffect(() => {
    if (line) {
      const bounds = boundsOf(line);
      if (bounds) camera.current?.fitBounds(bounds, { padding: PADDING, duration: 600 });
    } else if (found && !found.marked) {
      camera.current?.easeTo({ center: [found.lng, found.lat], zoom: 15 });
    }
  }, [found, line]);

  return (
    <View style={styles.wrap}>
      <BaseMap onLongPress={onLongPress}>
        <Camera ref={camera} initialViewState={initialView} />
        <GeoJSONSource
          id="demand"
          data={{
            type: 'FeatureCollection',
            features: points.map((p) => ({
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] },
              properties: {
                ...circleSize(p),
                color: INTENSITY_STYLE[p.intensity].color,
                label: `${p.name}\n${p.count} open order${p.count === 1 ? '' : 's'}`,
              },
            })),
          }}
        >
          <Layer
            id="demand-area"
            type="circle"
            paint={{
              'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 0, ['get', 'r0'], 22, ['get', 'r22']],
              'circle-color': ['get', 'color'],
              'circle-opacity': 0.25,
              'circle-stroke-color': ['get', 'color'],
              'circle-stroke-width': 2,
            }}
          />
          <Layer
            id="demand-label"
            type="symbol"
            layout={{ 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 13 }}
            paint={{ 'text-color': colors.black, 'text-halo-color': colors.white, 'text-halo-width': 2 }}
          />
        </GeoJSONSource>
        {line ? <RouteLine line={line} /> : null}
        {found ? <Pin at={found} title={found.label} icon="search" color="#7c3aed" /> : null}
        {/* A position means the rider has allowed location, which this needs. */}
        {rider ? <NativeUserLocation /> : null}
      </BaseMap>

      <View style={styles.legend}>
        {(['HIGH', 'MEDIUM', 'LOW'] as DemandIntensity[]).map((level) => (
          <View key={level} style={styles.legendRow}>
            <View style={[styles.legendDot, { backgroundColor: INTENSITY_STYLE[level].color }]} />
            <Text style={styles.legendText}>{INTENSITY_STYLE[level].label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
  },
  legend: {
    position: 'absolute',
    top: spacing.sm,
    left: spacing.sm,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    gap: spacing.xs,
    ...shadow.card,
  },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  legendText: {
    fontSize: font.size.xs,
    color: colors.text,
    fontWeight: font.weight.medium,
  },
});
