/** The map pin of a branch: press the map, search an address, or type the two numbers. */
import { useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import type { CameraRef } from '@maplibre/maplibre-react-native';
import { PlaceSearch } from '@/components/riders/place-search';
import { Button, Field, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import type { LatLng } from '@/lib/map-core';
import { saidBy } from '@/lib/menu';
import { space } from '@/lib/theme';
import { AreaMap } from './area-map';

export interface PinAddress { line1?: string; city?: string; state?: string; postalCode?: string }
const number = (t: string) => (/^-?\d{1,3}(\.\d+)?$/.test(t.trim()) ? Number(t) : null);

export function PinPicker({ pin, address, onPin, onAddress }: { pin: LatLng | null; /** To look it up in the maps app. */ address: string; onPin: (p: LatLng) => void; onAddress: (a: PinAddress) => void }) {
  const camera = useRef<CameraRef>(null);
  const middle = useRef<LatLng | null>(null);
  const { toast } = useFeedback();
  const [searching, setSearching] = useState(false);
  const [typing, setTyping] = useState<{ lat: string; lng: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const go = (p: LatLng) => { onPin(p); camera.current?.easeTo({ center: [p.lng, p.lat], zoom: 17, duration: 500 }); };
  const typed = typing && { lat: number(typing.lat), lng: number(typing.lng) };

  async function takeAddress() {
    if (!pin) return;
    setBusy(true);
    try {
      const a = await api<PinAddress>(`/api/admin/addresses/reverse?lat=${pin.lat}&lng=${pin.lng}`);
      if (!a.line1 && !a.city) { toast('No address is known for this place. Type it yourself.', 'info'); return; }
      onAddress(a);
      toast('Address filled in. Check it before you save.', 'info');
    } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(false); }
  }

  return (
    <View style={{ gap: space.md }}>
      <AreaMap camera={camera} height={300} pin={pin} onPress={onPin} onMoved={(p) => { middle.current = p; }} />
      <Txt v="small" color="muted">{pin ? 'Press the map to move the pin to the door of the restaurant.' : 'Press the map where the door of the restaurant is.'}</Txt>
      {pin && <Txt v="small" num selectable translate="no">{`${pin.lat.toFixed(6)}, ${pin.lng.toFixed(6)}`}</Txt>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button small kind="outline" icon="search" title="Find a place" style={{ minHeight: 48, flexGrow: 1 }} onPress={() => setSearching(true)} />
        <Button small kind="outline" icon="create-outline" title="Type the coordinates" style={{ minHeight: 48, flexGrow: 1 }} onPress={() => setTyping(typing ? null : { lat: pin ? String(pin.lat) : '', lng: pin ? String(pin.lng) : '' })} />
        {pin && <Button small kind="outline" icon="home-outline" title="Use the address of the pin" busy={busy} style={{ minHeight: 48, flexGrow: 1 }} onPress={() => void takeAddress()} />}
        <Button small kind="plain" icon="navigate-outline" title="Look in the maps app" style={{ minHeight: 48, flexGrow: 1 }}
          onPress={() => { Linking.openURL(pin ? `geo:${pin.lat},${pin.lng}?q=${pin.lat},${pin.lng}` : `geo:0,0?q=${encodeURIComponent(address)}`).catch(() => toast('No maps app was found on this phone.', 'danger')); }} />
      </View>
      {typing && typed && (
        <View style={{ gap: space.md }}>
          <Field label="Latitude" value={typing.lat} keyboardType="numbers-and-punctuation" maxLength={20} onChangeText={(lat) => setTyping({ ...typing, lat })} />
          <Field label="Longitude" value={typing.lng} keyboardType="numbers-and-punctuation" maxLength={20} onChangeText={(lng) => setTyping({ ...typing, lng })} />
          <Button kind="soft" title="Put the pin there" disabled={typed.lat === null || typed.lng === null || Math.abs(typed.lat) > 90 || Math.abs(typed.lng) > 180} onPress={() => { go({ lat: typed.lat!, lng: typed.lng! }); setTyping(null); }} />
        </View>
      )}
      {searching && <PlaceSearch near={() => pin ?? middle.current} onClose={() => setSearching(false)} onPick={(f) => { setSearching(false); go({ lat: f.lat, lng: f.lng }); if (f.note) toast(f.note, 'info'); }} />}
    </View>
  );
}
