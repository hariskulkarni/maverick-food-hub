/** Where the kitchen is: move the map under the pin, search an address, or type the numbers. */
import { useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Camera, Map, type CameraRef } from '@maplibre/maplibre-react-native';
import { PlaceSearch } from '@/components/riders/place-search';
import { Button, Field, Screen, Txt } from '@/components/ui';
import type { LatLng } from '@/lib/map-core';
import { useMapStyle } from '@/lib/map-style';
import { inIndia } from '@/lib/setup-rules';
import { radius, space, useTheme } from '@/lib/theme';

const num = (t: string) => (/^-?\d+(\.\d+)?$/.test(t.trim()) ? Number(t) : null);
const PIN = 44;

/** A whole screen inside another one, which closes it on Android back. */
export function PlacePicker({ start, onClose, onPick }: { start: LatLng | null; onClose: () => void; onPick: (p: LatLng) => void }) {
  const { c, isDark } = useTheme();
  const { style, failed } = useMapStyle(isDark);
  const camera = useRef<CameraRef>(null);
  const [at, setAt] = useState<LatLng | null>(start);
  const [typed, setTyped] = useState<{ lat: string; lng: string } | null>(null);
  const [search, setSearch] = useState(false);
  const spot = typed ? (() => { const lat = num(typed.lat); const lng = num(typed.lng); return lat === null || lng === null ? null : { lat, lng }; })() : at;
  const wrong = spot && !inIndia(spot.lat, spot.lng) ? 'This place is outside India. Are the two numbers swapped?' : null;
  const jump = (p: LatLng) => { setAt(p); setTyped(null); camera.current?.flyTo({ center: [p.lng, p.lat], zoom: 17, duration: 600 }); };
  return (
    <Screen title="Where is the kitchen?" scroll={false} right={<Button small kind="plain" title="Cancel" onPress={onClose} style={{ minHeight: 48 }} />}
      footer={
        <>
          {typed ? (
            <View style={{ flexDirection: 'row', gap: space.md }}>
              <View style={{ flex: 1 }}><Field label="Latitude" value={typed.lat} onChangeText={(lat) => setTyped({ ...typed, lat })} keyboardType="numbers-and-punctuation" placeholder="16.3067" /></View>
              <View style={{ flex: 1 }}><Field label="Longitude" value={typed.lng} onChangeText={(lng) => setTyped({ ...typed, lng })} keyboardType="numbers-and-punctuation" placeholder="80.4365" /></View>
            </View>
          ) : <Txt v="small" color="muted" num translate="no" style={{ textAlign: 'center' }}>{at ? `${at.lat.toFixed(6)}, ${at.lng.toFixed(6)}` : '—'}</Txt>}
          {wrong ? <Txt v="small" color="danger" accessibilityLiveRegion="polite">{wrong}</Txt> : null}
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button small kind="outline" icon="search" title="Search" onPress={() => setSearch(true)} style={{ flex: 1, minHeight: 48 }} />
            <Button small kind="outline" icon={typed ? 'map-outline' : 'keypad-outline'} title={typed ? 'Use the map' : 'Type the numbers'} onPress={() => setTyped(typed ? null : { lat: at ? String(at.lat) : '', lng: at ? String(at.lng) : '' })} style={{ flex: 1, minHeight: 48 }} />
          </View>
          <Button icon="checkmark" title="Use this place" disabled={!spot || !!wrong} onPress={() => { if (spot) onPick({ lat: Number(spot.lat.toFixed(6)), lng: Number(spot.lng.toFixed(6)) }); }} />
        </>
      }>
      <View style={{ flex: 1, minHeight: 160, backgroundColor: c.sunken }}>
        {style ? (
          <Map style={{ flex: 1 }} mapStyle={style} logo={false} attribution={false} touchPitch={false} touchRotate={false}
            // Only a move by hand chooses a place: the first view of all India is not one.
            onRegionDidChange={(e) => { if (!e.nativeEvent.userInteraction) return; const [lng, lat] = e.nativeEvent.center; setAt({ lat, lng }); setTyped(null); }}>
            <Camera ref={camera} initialViewState={start ? { center: [start.lng, start.lat], zoom: 16 } : { center: [79.5, 17], zoom: 5 }} />
          </Map>
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xl }}>
            <ActivityIndicator color={c.primary} />
            <Txt color="muted" style={{ textAlign: 'center' }}>{failed ? 'The map did not load. We keep trying. Search an address or type the numbers.' : 'Loading the map'}</Txt>
          </View>
        )}
        {style && <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: PIN, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="location" size={PIN} color={c.primary} /></View>}
        <View pointerEvents="none" style={{ position: 'absolute', top: space.md, left: space.lg, right: space.lg, alignItems: 'center', gap: space.xs }}>
          <View style={{ backgroundColor: c.card, borderRadius: radius.pill, paddingHorizontal: space.lg, paddingVertical: space.sm }}><Txt v="small">Move the map until the pin is on the kitchen.</Txt></View>
        </View>
        <Txt v="small" color="muted" translate="no" style={{ position: 'absolute', left: space.sm, bottom: space.xs, fontSize: 10 }}>OpenFreeMap © OpenMapTiles © OpenStreetMap contributors</Txt>
      </View>
      {search && <PlaceSearch near={() => at} onClose={() => setSearch(false)} onPick={(p) => { setSearch(false); jump(p); }} />}
    </Screen>
  );
}
