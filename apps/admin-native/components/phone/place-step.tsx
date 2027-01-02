import { Button, Card, Chips, Field, Txt } from '@/components/ui';
import { View } from 'react-native';
import { Note, Segments, Tick, TimeField } from '@/components/menu/parts';
import { day } from '@/lib/format';
import { exact } from '@/lib/orders';
import { areaNote, inAnHour, istInstant, istParts, MAX_SCHEDULE_DAYS, type Draft, type Entry, type PhoneMenu, type SavedAddress } from '@/lib/phone-order';
import { space } from '@/lib/theme';
import type { QuoteState } from './use';

function AreaCheck({ draft, quote: s }: { draft: Draft; quote: QuoteState }) {
  if (!draft.addressId && !draft.address) return <Note tone="neutral">Add the street and put the pin on the map to see whether you deliver there.</Note>;
  if (s.error) return <><Note tone="danger">{`Could not check the area. ${s.error}`}</Note><Button kind="outline" icon="refresh" title="Try again" onPress={s.retry} /></>;
  const q = s.quote;
  if (!q || s.updating) return <Note tone="neutral">Checking the delivery area…</Note>;
  if (q.serviceable === false) return <Note tone="danger">{['You do not deliver there.', ...q.problems, 'Offer pickup, or check the pin.'].join(' ')}</Note>;
  return (
    <Card tone="success">
      <Txt v="strong">You deliver there.</Txt>
      {q.distanceKm != null && <Txt v="small">{`${q.distanceKm.toFixed(1)} km away`}</Txt>}
      <Txt v="small">{q.delivery > 0 ? `Delivery costs ${exact(q.delivery)}` : 'Free delivery'}</Txt>
      {q.etaMin ? <Txt v="small">{`About ${q.etaMin} minutes`}</Txt> : null}
    </Card>
  );
}

export function PlaceStep({ draft, menu, saved, quote, entry, pinArea, adding, onAdding, onEntry, onMap, onType, onWhen, onSaved }: {
  draft: Draft; menu?: PhoneMenu; saved: SavedAddress[]; quote: QuoteState;
  /** The form of a new address, and what the map says about its pin. */
  entry: Entry; pinArea: { postalCode: string; city: string } | null; adding: boolean;
  onAdding: () => void; onEntry: (change: Partial<Entry>) => void; onMap: () => void;
  onType: (t: 'PICKUP' | 'DELIVERY') => void; onWhen: (iso: string | null) => void; onSaved: (a: SavedAddress) => void;
}) {
  // An order being changed can have an address that is not in the caller's list.
  const list = draft.addressId && !saved.some((a) => a.id === draft.addressId) ? [{ id: draft.addressId, label: 'This order', line: draft.addressLine, lat: null, lng: null }, ...saved] : saved;
  const fresh = adding || !list.length;
  const off = (['PICKUP', 'DELIVERY'] as const).filter((t) => menu?.branch[t === 'PICKUP' ? 'pickup' : 'delivery'] === false);
  const when = draft.scheduledFor ? istParts(draft.scheduledFor) : null;
  const today = istParts(Date.now()).day;
  const warning = pinArea && areaNote(pinArea, entry);
  return (
    <>
      <Segments label="How does the customer get the order?" value={draft.fulfillmentType} onChange={onType}
        options={([{ id: 'PICKUP', label: 'Pickup' }, { id: 'DELIVERY', label: 'Delivery' }] as const).filter((o) => !off.includes(o.id))} />
      {off.map((t) => <Txt key={t} v="small" color="muted">{t === 'PICKUP' ? 'Pickup is turned off for this branch.' : 'Delivery is turned off for this branch.'}</Txt>)}

      <Segments label="When?" value={when ? 'later' : 'now'} options={[{ id: 'now', label: 'As soon as possible' }, { id: 'later', label: 'At a set time' }]} onChange={(v) => onWhen(v === 'now' ? null : draft.scheduledFor ?? inAnHour())} />
      {when && (
        <Card>
          <View style={{ marginHorizontal: -space.lg }}>
            <Chips value={String(when.day)} onChange={(d) => onWhen(istInstant(Number(d), when.min))}
              items={Array.from({ length: MAX_SCHEDULE_DAYS + 1 }, (_, i) => ({ id: String(today + i), label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : day(istInstant(today + i, 720)) }))} />
          </View>
          <View style={{ flexDirection: 'row' }}><TimeField label="Time" value={when.min} onChange={(min) => onWhen(istInstant(when.day, min))} /></View>
        </Card>
      )}

      {draft.fulfillmentType === 'DELIVERY' && (
        <>
          <View accessibilityLiveRegion="polite" style={{ gap: space.sm }}><AreaCheck draft={draft} quote={quote} /></View>
          {!!list.length && (
            <Card>
              <Txt v="heading" accessibilityRole="header">Where to?</Txt>
              {list.map((a) => <Tick key={a.id} raw title={`${a.label}: ${a.line}`} on={!fresh && draft.addressId === a.id} onPress={() => onSaved(a)} />)}
              <Tick title="A new address" on={fresh} onPress={onAdding} />
            </Card>
          )}
          {fresh && (
            <Card>
              <Txt v="heading" accessibilityRole="header">New address</Txt>
              <Button kind={entry.pin ? 'outline' : 'primary'} icon={entry.pin ? 'checkmark-circle' : 'map'} title={entry.pin ? 'The pin is set. Move it' : 'Find the place on the map'} onPress={onMap} />
              {warning ? <Note>{warning}</Note> : null}
              <Field label="House number and street" value={entry.line1} maxLength={200} onChangeText={(line1) => onEntry({ line1 })} />
              <Field label="Apartment, landmark (optional)" value={entry.line2} maxLength={200} onChangeText={(line2) => onEntry({ line2 })} />
              <Field label="City" value={entry.city} maxLength={60} onChangeText={(city) => onEntry({ city })} />
              <Field label="State" value={entry.state} maxLength={60} onChangeText={(state) => onEntry({ state })} />
              <Field label="PIN code" value={entry.postalCode} maxLength={12} keyboardType="number-pad" onChangeText={(postalCode) => onEntry({ postalCode })} />
              <Segments label="Label" value={entry.label} options={[{ id: 'Home', label: 'Home' }, { id: 'Work', label: 'Work' }, { id: 'Other', label: 'Other' }]} onChange={(label) => onEntry({ label })} />
            </Card>
          )}
        </>
      )}
    </>
  );
}
