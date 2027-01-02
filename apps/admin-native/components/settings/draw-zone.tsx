/** Drawing the area of a zone on the map: corner by corner, as a circle, or from the time a rider needs. */
import { useRef, useState } from 'react';
import { View } from 'react-native';
import type { CameraRef } from '@maplibre/maplibre-react-native';
import { Note, Pick, Segments } from '@/components/menu/parts';
import { PlaceSearch } from '@/components/riders/place-search';
import { Button, Card, Field, Row, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { kmBetween, kmText, type LatLng } from '@/lib/map-core';
import { saidBy } from '@/lib/menu';
import { amountOf, typedAmount } from '@/lib/menu-rules';
import { crossesItself, edgeKm, ringAreaKm2, suggestedRing, toLatLng, zoneContains, type LngLat, type ZoneArea, type ZoneForm, type ZoneRow } from '@/lib/settings-rules';
import { space } from '@/lib/theme';
import { AreaMap } from './area-map';
import { shapeOf } from './zones';

/** Where a new corner goes: into the edge that gets longer by the least. */
function placeFor(ring: LngLat[], p: LngLat): number {
  const d = (a: LngLat, b: LngLat) => kmBetween(toLatLng(a), toLatLng(b));
  let best = { i: ring.length, more: Infinity };
  ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length]; const more = d(a, p) + d(p, b) - d(a, b); if (more < best.more) best = { i: i + 1, more }; });
  return best.i;
}
const MINUTES = ['5', '10', '15', '20', '25', '30', '40'].map((m) => ({ id: m, label: `${m} minutes` }));
type Place = LatLng & { label: string; pincode?: string };

export function DrawZone({ f, set, branch, others }: { f: ZoneForm; set: (p: Partial<ZoneForm>) => void; branch: { id: string; pin: LatLng | null }; /** The other saved zones of the branch. */ others: ZoneRow[] }) {
  const camera = useRef<CameraRef>(null);
  const middle = useRef<LatLng | null>(null);
  const { toast } = useFeedback();
  const [mode, setMode] = useState<'draw' | 'change' | 'measure'>(f.polygon.length > 2 ? 'change' : 'draw');
  const [corner, setCorner] = useState<number | null>(null);
  const [line, setLine] = useState<LatLng[]>([]);
  const [found, setFound] = useState<Place | null>(null);
  const [searching, setSearching] = useState(false);
  const [minutes, setMinutes] = useState('15');
  const [idea, setIdea] = useState<LngLat[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [fit, setFit] = useState(0);

  const drawn = f.type === 'POLYGON';
  const radius = amountOf(f.radiusKm) || null;
  const now: ZoneArea = { type: f.type, polygon: f.polygon, centerLat: f.center?.lat ?? null, centerLng: f.center?.lng ?? null, radiusKm: radius, pincodes: f.pincodes };
  const ring = f.polygon;
  const mine = drawn ? (ring.length > 1 ? [{ ring, kind: 'mine' as const }] : []) : shapeOf({ ...now, name: '' }, 'mine');
  const area = drawn ? (ring.length > 2 ? ringAreaKm2(ring) : 0) : Math.PI * (radius ?? 0) ** 2;
  const round = drawn ? edgeKm(ring) : 2 * Math.PI * (radius ?? 0);
  const way = line.slice(1).reduce((km, p, i) => km + kmBetween(line[i], p), 0);

  const press = (p: LatLng) => {
    if (mode === 'measure') return setLine([...line, p]);
    if (!drawn) return set({ center: p });
    const at: LngLat = [p.lng, p.lat];
    if (corner !== null) { set({ polygon: ring.map((c, i) => (i === corner ? at : c)) }); return setCorner(null); }
    if (ring.length >= 2000) return toast('An area can have 2000 corners at most.', 'danger');
    if (mode === 'draw' || ring.length < 3) return set({ polygon: [...ring, at] });
    const i = placeFor(ring, at);
    set({ polygon: [...ring.slice(0, i), at, ...ring.slice(i)] });
  };
  const clear = () => { set(drawn ? { polygon: [] } : { center: null, radiusKm: '' }); setCorner(null); setLine([]); setIdea(null); setMode('draw'); };
  async function suggest() {
    setBusy(true);
    try {
      const a = suggestedRing((await api<{ area: unknown }>('/api/geo/reach', { json: { branchId: branch.id, minutes: Number(minutes) } })).area);
      if (a) { setIdea(a); setFit((n) => n + 1); } else toast('This is not available yet. Draw the area yourself.', 'info');
    } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(false); }
  }

  const help = mode === 'measure' ? 'Press the map at each point of the way you want to measure.'
    : !drawn ? 'Press the map where the middle of the circle is, then type how far it reaches.'
    : corner !== null ? 'Press the map where this corner belongs.'
    : mode === 'draw' ? 'Press the map at each corner of the area, one after the other.'
    : 'Press a corner to move or remove it. Press anywhere else to add a corner.';
  const button = { minHeight: 48, flexGrow: 1 } as const;

  return (
    <View style={{ gap: space.md }}>
      <AreaMap camera={camera} pin={branch.pin} found={found} line={line} corners={drawn && mode !== 'measure' ? ring : []} chosen={corner} fit={String(fit)}
        shapes={[...others.flatMap((z) => shapeOf(z, z.isActive ? 'other' : 'off')), ...mine, ...(idea ? [{ ring: idea, kind: 'idea' as const }] : [])]}
        onPress={press} onCorner={(i) => setCorner(corner === i ? null : i)} onMoved={(p) => { middle.current = p; }} />
      <Txt v="strong" accessibilityLiveRegion="polite">{help}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {corner !== null && <Button small kind="danger" icon="trash-outline" title="Remove this corner" style={button} onPress={() => { set({ polygon: ring.filter((_, i) => i !== corner) }); setCorner(null); }} />}
        {drawn && mode === 'draw' && ring.length > 0 && <Button small kind="outline" icon="arrow-undo-outline" title="Take back the last corner" style={button} onPress={() => set({ polygon: ring.slice(0, -1) })} />}
        {drawn && mode === 'draw' && ring.length > 2 && <Button small kind="soft" icon="checkmark" title="The area is complete" style={button} onPress={() => setMode('change')} />}
        {mode === 'measure'
          ? <Button small kind="soft" icon="checkmark" title="Stop measuring" style={button} onPress={() => { setLine([]); setMode(ring.length > 2 ? 'change' : 'draw'); }} />
          : <Button small kind="outline" icon="resize-outline" title="Measure a distance" style={button} onPress={() => { setCorner(null); setMode('measure'); }} />}
        <Button small kind="outline" icon="search" title="Check an address" style={button} onPress={() => setSearching(true)} />
        {(ring.length > 0 || !drawn) && <Button small kind="plain" icon="refresh" title="Start again" style={button} onPress={clear} />}
      </View>
      {!drawn && <Field label="How far the circle reaches (km)" value={f.radiusKm} keyboardType="decimal-pad" maxLength={6} onChangeText={(t) => set({ radiusKm: typedAmount(t) })} />}
      {!drawn && branch.pin && <Button small kind="plain" icon="business-outline" title="Put the middle on the branch" style={{ minHeight: 48 }} onPress={() => set({ center: branch.pin })} />}
      {area > 0 && <Txt v="small" num>{`Area: ${area.toFixed(2)} km², ${kmText(round)} around${drawn ? `, ${ring.length} corners` : ''}.`}</Txt>}
      {mode === 'measure' && line.length > 1 && <Txt v="small" num>{`Measured: ${kmText(way)}, straight between the points.`}</Txt>}
      {drawn && ring.length > 3 && crossesItself(ring) && <Note tone="danger">The edges of the area cross each other. Move or remove a corner.</Note>}
      {found && (
        <Card>
          <Txt v="heading" translate="no">{found.label}</Txt>
          <Txt v="small" color="muted">Is this place inside each zone?</Txt>
          {[{ ...now, id: 'now', name: f.name.trim() || 'This zone', isActive: f.isActive }, ...others].map((z) => {
            const unknown = z.type === 'PINCODE' && !found.pincode;
            const inside = zoneContains(z, found);
            return <Row key={z.id} raw icon={unknown ? 'help-circle-outline' : inside ? 'checkmark-circle' : 'close-circle-outline'} tone={inside ? 'success' : 'neutral'} title={z.name} right={<Txt v="small">{unknown ? 'PIN code not known' : inside ? 'Inside' : 'Outside'}</Txt>} />;
          })}
          <Button small kind="plain" title="Remove this place" style={{ minHeight: 48 }} onPress={() => setFound(null)} />
        </Card>
      )}
      {drawn && branch.pin && (
        <Card style={{ gap: space.md }}>
          <Txt v="heading">Area a rider reaches in</Txt>
          <Pick label="Time on the road" value={minutes} options={MINUTES} onChange={setMinutes} />
          <Button kind="outline" icon="timer-outline" title="Suggest an area" busy={busy} onPress={() => void suggest()} />
          {idea && (
            <>
              <Txt v="small">{`Suggested area, with a broken line on the map: ${ringAreaKm2(idea).toFixed(1)} km². Nothing changes until you use it and save the zone.`}</Txt>
              <Button kind="soft" title={ring.length ? 'Use it instead of my drawing' : 'Use this area'} onPress={() => { set({ polygon: idea }); setIdea(null); setCorner(null); setMode('change'); }} />
              <Button kind="plain" title="Remove the suggestion" onPress={() => setIdea(null)} />
            </>
          )}
        </Card>
      )}
      {searching && <PlaceSearch near={() => branch.pin ?? middle.current} onClose={() => setSearching(false)} onPick={(p) => { setSearching(false); setFound(p); camera.current?.easeTo({ center: [p.lng, p.lat], zoom: 14, duration: 500 }); }} />}
    </View>
  );
}

export const TypeChoice = ({ value, onChange }: { value: ZoneForm['type']; onChange: (t: ZoneForm['type']) => void }) =>
  <Segments label="Kind of zone" value={value} options={[{ id: 'POLYGON', label: 'Draw on the map' }, { id: 'CIRCLE', label: 'Circle' }, { id: 'PINCODE', label: 'PIN codes' }]} onChange={onChange} />;
