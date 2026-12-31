/**
 * Map of a job: pickup and drop pins, the road line to the next stop and the rider.
 * Two buttons: follow me (the map turns with the direction of travel) and show the
 * whole route. Moving the map by hand stops following.
 */
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Camera, NativeUserLocation, type CameraRef } from '@maplibre/maplibre-react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing, font, shadow } from '../lib/theme';
import type { FoundPlace } from '../lib/api-dispatch';
import type { LatLng } from '../lib/geo';
import { boundsOf } from '../lib/map-core';
import { BaseMap, Pin, RouteLine } from './base-map';

const PADDING = { top: 40, right: 64, bottom: 40, left: 40 };
const FOLLOW_ZOOM = 16.5;

export function DeliveryMap({
  pickup = null,
  drop = null,
  rider,
  found = null,
  line = null,
  fullScreen = false,
  onLongPress,
}: {
  pickup?: LatLng | null;
  drop?: LatLng | null;
  rider: LatLng | null;
  /** A place the rider searched for. */
  found?: FoundPlace | null;
  /** Road line to the next stop. */
  line?: LatLng[] | null;
  /** Fills its parent and follows the rider from the start, for guidance. */
  fullScreen?: boolean;
  /** The rider pressed and held a point. */
  onLongPress?: (p: LatLng) => void;
}) {
  const camera = useRef<CameraRef>(null);
  const [following, setFollowing] = useState(fullScreen);
  const points = [pickup, drop, found, rider].filter((p): p is LatLng => p != null);
  // Fixed at the start: a later change must not pull the map away from the rider's hand.
  const [initialView, setInitialView] = useState(startView);
  function startView() {
    if (fullScreen && rider) return { center: [rider.lng, rider.lat] as [number, number], zoom: FOLLOW_ZOOM };
    const bounds = boundsOf(points);
    return bounds ? { bounds, padding: PADDING } : undefined;
  }
  // An order without pins has its first point only when the phone knows where it is.
  if (!initialView && points.length > 0) setInitialView(startView());

  // Show a searched place as soon as it is found. A marked point is on the screen already.
  useEffect(() => {
    if (!found || found.marked || fullScreen) return;
    setFollowing(false);
    camera.current?.easeTo({ center: [found.lng, found.lat], zoom: 15 });
  }, [found, fullScreen]);

  if (points.length === 0) {
    return (
      <View style={styles.placeholder}>
        <Text style={styles.placeholderText}>
          No map for this order: the pickup and drop are not set on the map.
        </Text>
      </View>
    );
  }

  function followMe() {
    if (!rider) return;
    camera.current?.jumpTo({ center: [rider.lng, rider.lat], zoom: FOLLOW_ZOOM });
    setFollowing(true);
  }

  function showAll() {
    setFollowing(false);
    const bounds = boundsOf([...points, ...(line ?? [])]);
    if (bounds) camera.current?.fitBounds(bounds, { padding: PADDING, bearing: 0, duration: 600 });
  }

  return (
    <View style={fullScreen ? styles.fill : styles.wrap}>
      <BaseMap inPage={!fullScreen} onLongPress={onLongPress}>
        <Camera
          ref={camera}
          initialViewState={initialView}
          trackUserLocation={following && rider ? 'course' : undefined}
          onTrackUserLocationChange={(e) => {
            if (!e.nativeEvent.trackUserLocation) setFollowing(false);
          }}
        />
        {line ? <RouteLine line={line} /> : null}
        {pickup ? <Pin at={pickup} title="Pickup" icon="restaurant" color={colors.primary} /> : null}
        {drop ? <Pin at={drop} title="Drop-off" icon="home" color={colors.success} /> : null}
        {found ? <Pin at={found} title={found.label} icon="search" color="#7c3aed" /> : null}
        {/* A position means the rider has allowed location, which this needs. */}
        {rider ? <NativeUserLocation mode={following ? 'course' : 'default'} /> : null}
      </BaseMap>
      <View style={styles.buttons}>
        <MapButton icon="scan-outline" label="Show the whole route" onPress={showAll} />
        {rider ? (
          <MapButton icon="navigate" label="Follow me" active={following} onPress={followMe} />
        ) : null}
      </View>
    </View>
  );
}

function MapButton({
  icon,
  label,
  active = false,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  active?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={[styles.button, active && styles.buttonActive]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
    >
      <Ionicons name={icon} size={24} color={active ? colors.white : colors.primary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  wrap: {
    height: 280,
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.md,
  },
  buttons: { position: 'absolute', right: spacing.sm, bottom: spacing.lg, gap: spacing.sm },
  button: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.card,
  },
  buttonActive: { backgroundColor: colors.primary },
  placeholder: {
    minHeight: 90,
    borderRadius: radius.lg,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    marginBottom: spacing.md,
  },
  placeholderText: { fontSize: font.size.sm, color: colors.textMuted, textAlign: 'center' },
});
