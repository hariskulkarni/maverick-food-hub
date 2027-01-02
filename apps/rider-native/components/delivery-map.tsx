/**
 * Map of a job: pickup and drop pins, the road line to the next stop and the rider.
 * Buttons: follow me, the whole route, zoom, north up or direction of travel up, day or
 * night. Moving the map by hand stops following. The size suits gloves.
 */
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Camera, NativeUserLocation, type CameraRef, type MapRef } from '@maplibre/maplibre-react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing, font, shadow } from '../lib/theme';
import type { FoundPlace } from '../lib/api-dispatch';
import type { LatLng } from '../lib/geo';
import { boundsOf, isNight, nightMap, type NightChoice } from '../lib/map-core';
import { readCache, writeCache } from '../lib/training-cache';
import { BaseMap, Pin, RouteLine } from './base-map';

const PADDING = { top: 40, right: 72, bottom: 40, left: 72 };
const FOLLOW_ZOOM = 16.5;
const PREFS_KEY = 'map_prefs';

interface MapPrefs {
  northUp: boolean;
  night: NightChoice | null;
}

export function DeliveryMap({
  pickup = null,
  drop = null,
  rider,
  found = null,
  line = null,
  onward = null,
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
  /** Road line from the restaurant to the customer, before pickup. */
  onward?: LatLng[] | null;
  /** Fills its parent and follows the rider from the start, for guidance. */
  fullScreen?: boolean;
  /** The rider pressed and held a point. */
  onLongPress?: (p: LatLng) => void;
}) {
  const camera = useRef<CameraRef>(null);
  const map = useRef<MapRef>(null);
  const [following, setFollowing] = useState(fullScreen);
  const [prefs, setPrefs] = useState<MapPrefs>({ northUp: false, night: null });
  const night = nightMap(prefs.night, Date.now());
  useEffect(() => {
    void readCache<MapPrefs>(PREFS_KEY).then((c) => c && setPrefs(c.data));
  }, []);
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

  // The route arrives after the map: bring all of it into view, once for each stop and not for a new way to the same one.
  const end = line?.[line.length - 1];
  const stop = end ? `${end.lat.toFixed(3)},${end.lng.toFixed(3)}` : '';
  useEffect(() => {
    if (!stop || fullScreen || following) return;
    const bounds = boundsOf([...points, ...(line ?? []), ...(onward ?? [])]);
    if (!bounds) return;
    if (camera.current) camera.current.fitBounds(bounds, { padding: PADDING, bearing: 0, duration: 600 });
    else setInitialView({ bounds, padding: PADDING });
    // `stop` stands for the line.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stop]);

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
    camera.current?.jumpTo({ center: [rider.lng, rider.lat], zoom: FOLLOW_ZOOM, ...(prefs.northUp ? { bearing: 0 } : {}) });
    setFollowing(true);
  }

  function change(patch: Partial<MapPrefs>) {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    writeCache(PREFS_KEY, next);
  }

  function turnMap() {
    const northUp = !prefs.northUp;
    change({ northUp });
    if (northUp) camera.current?.setStop({ bearing: 0, duration: 300, easing: 'ease' }).catch(() => {});
  }

  async function zoomBy(steps: number) {
    const zoom = await map.current?.getZoom().catch(() => null);
    if (zoom != null) camera.current?.zoomTo(zoom + steps, { duration: 250 });
  }

  function showAll() {
    setFollowing(false);
    const bounds = boundsOf([...points, ...(line ?? []), ...(onward ?? [])]);
    if (bounds) camera.current?.fitBounds(bounds, { padding: PADDING, bearing: 0, duration: 600 });
  }

  return (
    <View style={fullScreen ? styles.fill : styles.wrap}>
      <BaseMap inPage={!fullScreen} onLongPress={onLongPress} night={night} mapRef={map}>
        <Camera
          ref={camera}
          initialViewState={initialView}
          trackUserLocation={following && rider ? (prefs.northUp ? 'default' : 'course') : undefined}
          onTrackUserLocationChange={(e) => {
            if (!e.nativeEvent.trackUserLocation) setFollowing(false);
          }}
        />
        {onward ? <RouteLine line={onward} onward /> : null}
        {line ? <RouteLine line={line} /> : null}
        {pickup ? <Pin at={pickup} title="Pickup" icon="restaurant" color={colors.primaryText} /> : null}
        {drop ? <Pin at={drop} title="Drop-off" icon="home" color={colors.successText} /> : null}
        {found ? <Pin at={found} title={found.label} icon="search" color="#7c3aed" /> : null}
        {/* A position means the rider has allowed location, which this needs. */}
        {rider ? <NativeUserLocation mode={following ? 'course' : 'default'} /> : null}
      </BaseMap>
      <View style={[styles.buttons, styles.left]}>
        <MapButton icon="add" label="Zoom in" onPress={() => void zoomBy(1)} />
        <MapButton icon="remove" label="Zoom out" onPress={() => void zoomBy(-1)} />
        <MapButton
          icon={prefs.northUp ? 'compass' : 'compass-outline'}
          label="Keep north at the top"
          active={prefs.northUp}
          onPress={turnMap}
        />
        <MapButton
          icon={night ? 'sunny-outline' : 'moon-outline'}
          label={night ? 'Day map' : 'Night map'}
          onPress={() => change({ night: { night: !night, clock: isNight(Date.now()) } })}
        />
      </View>
      <View style={[styles.buttons, styles.right]}>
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
      <Ionicons name={icon} size={24} color={active ? colors.white : colors.primaryText} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  wrap: {
    height: 320,
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.md,
  },
  buttons: { position: 'absolute', bottom: spacing.lg, gap: spacing.sm },
  left: { left: spacing.sm },
  right: { right: spacing.sm },
  button: {
    width: 56,
    height: 56,
    borderRadius: 28,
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
