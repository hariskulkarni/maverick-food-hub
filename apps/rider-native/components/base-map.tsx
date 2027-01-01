/**
 * The one map of the app: MapLibre with OpenFreeMap tiles, on Android and iOS,
 * with no key. Also the pins and the route line that every map draws.
 */
import type { ReactNode, Ref } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { GeoJSONSource, Layer, Map, Marker, type MapRef } from '@maplibre/maplibre-react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, font, spacing } from '../lib/theme';
import type { LatLng } from '../lib/geo';
import { useMapStyle } from '../lib/map-style';

export function BaseMap({
  children,
  inPage = true,
  onLongPress,
  night,
  mapRef,
}: {
  children: ReactNode;
  /** False for a map that fills the screen. */
  inPage?: boolean;
  onLongPress?: (p: LatLng) => void;
  /** The dark map. Without it the time of day decides. */
  night?: boolean;
  mapRef?: Ref<MapRef>;
}) {
  const mapStyle = useMapStyle(night);
  if (!mapStyle) {
    return (
      <View style={styles.waiting}>
        <Text style={styles.waitingText}>Loading the map. It needs a connection the first time.</Text>
      </View>
    );
  }
  return (
    <View style={styles.fill}>
      <Map
        ref={mapRef}
        style={styles.fill}
        mapStyle={mapStyle}
        // The faster view does not scroll or round its corners with the page on Android.
        androidView={inPage ? 'texture' : 'surface'}
        touchPitch={false}
        // Shows only on a turned map: a tap turns it back to north. Clear of the buttons and the legend.
        compass
        compassPosition={inPage ? { top: spacing.sm, right: spacing.sm } : { top: spacing.sm, left: spacing.sm }}
        onLongPress={
          onLongPress &&
          ((e) => {
            const [lng, lat] = e.nativeEvent.lngLat;
            onLongPress({ lat, lng });
          })
        }
        logo={false}
        attribution={false}
      >
        {children}
      </Map>
      <Text
        style={styles.credit}
        accessibilityRole="link"
        onPress={() => {
          Linking.openURL('https://www.openstreetmap.org/copyright').catch(() => {});
        }}
      >
        OpenFreeMap © OpenMapTiles © OpenStreetMap contributors
      </Text>
    </View>
  );
}

export function Pin({
  at,
  title,
  icon,
  color,
}: {
  at: LatLng;
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
}) {
  return (
    <Marker lngLat={[at.lng, at.lat]}>
      <View style={[styles.pin, { backgroundColor: color }]} accessible accessibilityLabel={title}>
        <Ionicons name={icon} size={18} color={colors.white} />
      </View>
    </Marker>
  );
}

/** `onward` is the lighter line of the part after the next stop. */
export function RouteLine({ line, onward = false }: { line: LatLng[]; onward?: boolean }) {
  const id = onward ? 'onward' : 'route';
  return (
    <GeoJSONSource
      id={id}
      data={{
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: line.map((p) => [p.lng, p.lat]) },
      }}
    >
      <Layer
        id={`${id}-edge`}
        type="line"
        layout={{ 'line-cap': 'round', 'line-join': 'round' }}
        paint={{ 'line-color': '#ffffff', 'line-width': 10 }}
      />
      <Layer
        id={`${id}-line`}
        type="line"
        layout={{ 'line-cap': 'round', 'line-join': 'round' }}
        paint={{ 'line-color': onward ? '#93b4f5' : '#1d4ed8', 'line-width': 6 }}
      />
    </GeoJSONSource>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  waiting: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    backgroundColor: colors.card,
  },
  waitingText: { fontSize: font.size.sm, color: colors.textMuted, textAlign: 'center' },
  credit: {
    position: 'absolute',
    left: 0,
    bottom: 0,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.8)',
    color: '#333333',
    fontSize: 10,
  },
  pin: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 3,
    borderColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
