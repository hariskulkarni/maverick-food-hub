/** Find a place on the riders map: an address, a map link, a plus code or coordinates. The server does the searching (/api/geo/resolve). */
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { Button, Card, Field, IconButton, Row, Sheet, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { kmText, nearestRiders, type LatLng, type ListRider } from '@/lib/map-core';
import { space } from '@/lib/theme';
import { saidBy, STATE } from './parts';

export interface Found extends LatLng { label: string; /** What the server adds, for example that this is only the area. */ note: string | null }
interface Answer { places: (LatLng & { label: string })[]; message: string | null }

export function PlaceSearch({ near, onClose, onPick }: { /** Prefers results round here. */ near: () => LatLng | null; onClose: () => void; onPick: (f: Found) => void }) {
  const [text, setText] = useState('');
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError('');
    setAnswer(null);
    try {
      const a = await api<Answer>('/api/geo/resolve', { json: { text: text.trim(), near: near() ?? undefined } });
      if (a.places.length === 1) return onPick({ ...a.places[0], note: a.message });
      setAnswer(a);
    } catch (e) { setError(saidBy(e)); }
    setBusy(false);
  };
  return (
    <Sheet open onClose={onClose} title="Find a place">
      <Field label="Address, map link or coordinates" value={text} onChangeText={(v) => { setText(v); setError(''); }} error={error} maxLength={2000} autoFocus autoCorrect={false} returnKeyType="search" onSubmitEditing={() => void go()} />
      <Button icon="search" title="Search" busy={busy} disabled={!text.trim()} onPress={() => void go()} />
      {answer?.message ? <Txt accessibilityLiveRegion="polite">{answer.message}</Txt> : null}
      {answer?.places.map((p, i) => <Row key={`${p.lat},${p.lng},${i}`} raw icon="location" title={p.label} onPress={() => onPick({ ...p, note: null })} />)}
      <Txt v="small" color="muted">Search data © OpenStreetMap contributors</Txt>
    </Sheet>
  );
}

/** The found place in the panel: who is nearest, and the way there in the phone's maps app. */
export function FoundCard({ place: p, riders, onRider, onClose }: { place: Found; riders: ListRider[]; onRider: (id: string) => void; onClose: () => void }) {
  const nearest = nearestRiders(riders, p);
  const spot = `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm }}>
        <View style={{ flex: 1, gap: space.xs }}>
          <Txt v="title" translate="no" accessibilityRole="header">{p.label}</Txt>
          <Txt v="small" color="muted" num selectable translate="no">{spot}</Txt>
        </View>
        <IconButton icon="close" label="Remove this place" onPress={onClose} />
      </View>
      {p.note ? <Txt color="warning">{p.note}</Txt> : null}
      <Button kind="outline" icon="navigate" title="Open in the maps app" onPress={() => { Linking.openURL(`geo:${spot}?q=${spot}`).catch(() => {}); }} />
      <Card>
        <Txt v="heading" accessibilityRole="header">Nearest riders</Txt>
        <Txt v="small" color="muted">In a straight line. The road is longer.</Txt>
        {nearest.map(({ rider: r, km }) => <Row key={r.id} raw icon={STATE[r.state].icon} tone={STATE[r.state].tone} title={r.name} right={kmText(km)} onPress={() => onRider(r.id)} />)}
        {!nearest.length && <Txt color="muted">No rider with a fresh position now.</Txt>}
      </Card>
    </View>
  );
}
