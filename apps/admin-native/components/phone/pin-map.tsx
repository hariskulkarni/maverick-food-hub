/** The customer's place: search it, then move the map until the pin stands on the door. A searched place counts only after "The customer is here". */
import { useRef, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Camera, Map, type CameraRef } from '@maplibre/maplibre-react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { Button, Row, Screen, SearchField, Txt } from '@/components/ui';
import { Note } from '@/components/menu/parts';
import { useDebounced } from '@/components/platform/hooks';
import { api } from '@/lib/api';
import type { LatLng } from '@/lib/map-core';
import { useMapStyle } from '@/lib/map-style';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';
import { said } from './use';

interface Found extends LatLng { label: string; pincode?: string }
/** What is known about the chosen spot. Fields are empty when the lookup did not answer: then the person types them. */
export interface Chosen { pin: LatLng; line1: string; city: string; state: string; postalCode: string }
const PIN = 48;

export function PinMap({ start, known, onDone }: { start: LatLng; /** `start` is a real place, not only the town. */ known: boolean; onDone: (c: Chosen) => void }) {
  const { c, isDark } = useTheme();
  const still = useReducedMotion();
  const { style, failed } = useMapStyle(isDark);
  const camera = useRef<CameraRef>(null);
  const middle = useRef(start);
  const [text, setText] = useState('');
  const [answer, setAnswer] = useState<{ places: Found[]; message: string | null } | null>(null);
  const [picked, setPicked] = useState<Found | null>(null);
  /** The middle of a town is nobody's door: the map must have been moved, or a place found. */
  const [moved, setMoved] = useState(known);
  const [busy, setBusy] = useState<'search' | 'pin' | null>(null);
  const typed = useDebounced(text).trim();
  // Only while typing: the free search services do not allow it, the server answers from its own or not at all.
  const suggest = useLoad<{ places: Found[] }>(typed.length > 1 && typed.length <= 100 && typed !== picked?.label && !answer ? `/api/geo/suggest?${new URLSearchParams({ q: typed, lat: String(start.lat), lng: String(start.lng) })}` : null);
  const list = answer?.places ?? suggest.data?.places ?? [];

  const pick = (p: Found) => {
    setPicked(p);
    setText(p.label);
    setAnswer(null);
    middle.current = { lat: p.lat, lng: p.lng };
    camera.current?.easeTo({ center: [p.lng, p.lat], zoom: 16, duration: still ? 0 : 600 });
  };
  async function search() {
    if (!text.trim() || busy) return;
    setBusy('search');
    try {
      const a = await api<{ places: Found[]; message: string | null }>('/api/geo/resolve', { json: { text: text.trim().slice(0, 2000), near: middle.current } });
      if (a.places.length === 1) { pick(a.places[0]!); if (a.message) setAnswer({ places: [], message: a.message }); } else setAnswer(a);
    } catch (e) { setAnswer({ places: [], message: said(e) }); }
    setBusy(null);
  }
  async function here() {
    setBusy('pin');
    const pin = { lat: middle.current.lat, lng: middle.current.lng };
    const got = await api<Partial<Chosen> | null>('/api/customer/addresses/reverse', { json: pin }).catch(() => null);
    onDone({ pin, line1: got?.line1 || picked?.label.slice(0, 120) || '', city: got?.city || '', state: got?.state || '', postalCode: got?.postalCode || picked?.pincode || '' });
  }

  return (
    <Screen back title="Where is the customer?" scroll={false}
      top={(
        <View style={{ paddingHorizontal: space.lg, gap: space.sm }}>
          <SearchField value={text} onChangeText={(v) => { setText(v); setAnswer(null); setPicked(null); }} placeholder="Address, landmark or map link" />
          {text.trim() && text !== picked?.label ? <Button small kind="soft" icon="search" title="Search" busy={busy === 'search'} onPress={() => void search()} style={{ minHeight: 48 }} /> : null}
          {answer?.message ? <Note>{answer.message}</Note> : null}
        </View>
      )}
      footer={list.length ? undefined : (
        <>
          <Txt v="small" color="muted">Move the map until the pin stands on the customer’s door.</Txt>
          <Button icon="location" title="The customer is here" busy={busy === 'pin'} disabled={!style || !(moved || picked)} onPress={() => void here()} />
        </>
      )}>
      <View style={{ flex: 1 }}>
        {!style ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xl, backgroundColor: c.sunken }}>
            <ActivityIndicator color={c.primary} />
            <Txt color="muted" style={{ textAlign: 'center' }}>{failed ? 'The map did not load. We keep trying.' : 'Loading the map'}</Txt>
          </View>
        ) : (
          <View style={{ flex: 1 }} importantForAccessibility="no-hide-descendants">
            <Map style={{ flex: 1 }} mapStyle={style} logo={false} attribution={false} touchPitch={false} touchRotate={false}
              onRegionWillChange={(e) => { if (e.nativeEvent.userInteraction) setMoved(true); }}
              onRegionDidChange={(e) => { const [lng, lat] = e.nativeEvent.center; middle.current = { lat, lng }; }}>
              <Camera ref={camera} initialViewState={{ center: [middle.current.lng, middle.current.lat], zoom: known || picked ? 16 : 12 }} />
            </Map>
            <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: PIN, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="location" size={PIN} color={c.primary} /></View>
            <Text onPress={() => { Linking.openURL('https://www.openstreetmap.org/copyright').catch(() => {}); }} maxFontSizeMultiplier={1} translate="no"
              style={{ position: 'absolute', left: 0, top: 0, paddingHorizontal: 6, paddingVertical: 2, fontSize: 10, color: c.text, backgroundColor: c.card, opacity: 0.85 }}>OpenFreeMap © OpenMapTiles © OpenStreetMap contributors</Text>
          </View>
        )}
      </View>
      {/* Over the map, which stays alive: a chosen place only moves it. */}
      {list.length > 0 && (
        <ScrollView keyboardShouldPersistTaps="handled" style={[StyleSheet.absoluteFill, { backgroundColor: c.bg }]} contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xxl }}>
          {list.map((p, i) => <Row key={`${p.lat},${p.lng},${i}`} raw icon="location-outline" title={p.label} onPress={() => pick(p)} />)}
          <Txt v="small" color="muted">Search data © OpenStreetMap contributors</Txt>
        </ScrollView>
      )}
    </Screen>
  );
}
