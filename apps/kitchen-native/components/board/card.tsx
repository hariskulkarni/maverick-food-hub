/** One order as the cook reads it from two metres away. */
import { useEffect, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useRecyclingState } from '@shopify/flash-list';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Button, IconButton, Txt, useFeedback, type IconName } from '@/components/ui';
import { saidBy } from '@/lib/api';
import { useBoard } from '@/lib/board';
import { clock, day } from '@/lib/format';
import { AGE, completionLabel, hasRider, isAllergy, isBeforeCooking, isCancelled, isCooking, minutesOf, needsRider, optionsOf, orderAge, PREP_MAX, PREP_MIN, PREP_STEP, STATUS, ZOOM, type Line, type Order, type ScreenSettings } from '@/lib/orders';
import { useTextSize } from '@/lib/prefs';
import { printTicket } from '@/lib/print';
import { radius, space, TOUCH_MAIN, useTheme } from '@/lib/theme';

const TYPES: Record<string, { text: string; icon: IconName }> = {
  DELIVERY: { text: 'Delivery', icon: 'bicycle' }, PICKUP: { text: 'Pickup', icon: 'bag-handle' }, DINE_IN: { text: 'Dine-in', icon: 'restaurant' },
};
const scheduled = (iso: string) => (day(iso) === day(new Date()) ? `Scheduled ${clock(iso)}` : `Scheduled ${day(iso)}, ${clock(iso)}`);

/** `past`: left the board already, only to read and print. */
export function OrderCard({ order: o, now, screen, restaurant, past, onRefuse }: { order: Order; now: number; screen: ScreenSettings; /** Shown when this login works for more than one. */ restaurant?: string; past?: boolean; onRefuse?: (o: Order) => void }) {
  const { c, tone } = useTheme();
  const z = ZOOM[useTextSize()];
  // On a phone a long Telugu word does not fit beside the number and would be cut anywhere.
  const dish = useWindowDimensions().width < 420 ? z * 0.8 : z;
  const minutes = minutesOf(o, now);
  const age = past ? 'ok' : orderAge(o, minutes, screen);
  const fresh = o.status === 'RECEIVED';
  const type = TYPES[o.fulfillmentType ?? 'DELIVERY'] ?? TYPES.DELIVERY!;
  const k = tone(AGE[age].tone);
  return (
    <View style={{ backgroundColor: c.card, borderRadius: radius.lg, borderWidth: age === 'ok' && !fresh ? 1 : 3, borderColor: age === 'red' || (fresh && age === 'ok') ? c.danger : age === 'yellow' ? c.warning : c.border, padding: space.md, gap: space.sm }}>
      {fresh && screen.flashNew && <Flash />}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
        <Txt v="title" num translate="no" accessibilityRole="header" style={{ fontSize: 24 * z, lineHeight: 32 * z }}>{o.code}</Txt>
        {past ? <Badge text={STATUS[o.status] ?? o.status} tone={isCancelled(o.status) ? 'danger' : 'neutral'} /> : (
          <View accessible accessibilityLabel={age === 'red' ? `Late, ${minutes} minutes` : `${minutes} minutes`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: k.bg, borderRadius: radius.sm, paddingHorizontal: space.sm, paddingVertical: 4 }}>
            <Ionicons name={AGE[age].icon} size={22 * z} color={k.fg} />
            <Txt v="heading" num style={{ color: k.fg, fontSize: 21 * z, lineHeight: 29 * z }}>{age === 'red' ? `${minutes} min, late` : `${minutes} min`}</Txt>
          </View>
        )}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        <Badge text={type.text} icon={type.icon} tone="primary" />
        {o.status === 'ACCEPTED' && <Badge text="Not started" icon="pause" tone="warning" />}
        {o.scheduledFor && <Badge text={scheduled(o.scheduledFor)} icon="calendar" tone="info" />}
        {o.fulfillmentType === 'DINE_IN' && o.reservation?.table?.name ? <Badge text={`Table ${o.reservation.table.name}`} /> : null}
        {o.fulfillmentType === 'PICKUP' && o.pickupCode ? <Badge text={`Code ${o.pickupCode}`} icon="key" /> : null}
        {o.code.startsWith('TEST-') && <Badge text="Test order" icon="flask" tone="warning" />}
      </View>
      {restaurant ? <Txt v="strong" color="primary" translate="no">{restaurant}</Txt> : null}
      {screen.showCustomer && o.customer?.name ? <Txt v="small" color="muted" translate="no">{o.customer.name}</Txt> : null}
      {o.customerNotes?.trim() ? <NoteBox title="Note for the whole order" text={o.customerNotes.trim()} z={z} /> : null}
      <View style={{ gap: space.sm }}>{o.items.map((i) => <Dish key={i.id} line={i} z={dish} />)}</View>
      {past ? <PrintButton order={o} wide /> : <Actions order={o} now={now} onRefuse={onRefuse} />}
    </View>
  );
}

/** Draws the eye to a new order, if the restaurant switched that on. */
function Flash() {
  const { c } = useTheme();
  const still = useReducedMotion();
  const o = useSharedValue(still ? 0.18 : 0);
  useEffect(() => { if (!still) o.set(withRepeat(withTiming(0.3, { duration: 600 }), -1, true)); }, [still, o]);
  const s = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: c.danger, borderRadius: radius.lg - 3 }, s]} />;
}

/** Nobody may miss this: full width, with an icon, and red when it speaks of an allergy. */
function NoteBox({ title, text, z }: { title?: string; text: string; z: number }) {
  const { c } = useTheme();
  const allergy = isAllergy(text);
  const bg = allergy ? c.danger : c.warning;
  return (
    <View accessible style={{ flexDirection: 'row', gap: space.sm, backgroundColor: bg, borderRadius: radius.sm, padding: space.sm }}>
      <Ionicons name={allergy ? 'warning' : 'chatbox-ellipses'} size={28 * z} color={c.card} />
      <View style={{ flex: 1 }}>
        {allergy ? <Txt v="strong" style={{ color: c.card, fontSize: 20 * z, lineHeight: 28 * z }}>ALLERGY</Txt> : title ? <Txt v="small" style={{ color: c.card }}>{title}</Txt> : null}
        <Txt v="heading" translate="no" style={{ color: c.card, fontSize: 21 * z, lineHeight: 29 * z }}>{text}</Txt>
      </View>
    </View>
  );
}

function Dish({ line: i, z }: { line: Line; z: number }) {
  const { c } = useTheme();
  const options = optionsOf(i);
  const many = i.quantity > 1;
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        {/* More than one looks different, so nobody cooks one of two. */}
        <View style={{ minWidth: 46 * z, alignSelf: 'flex-start', alignItems: 'center', borderRadius: radius.sm, paddingHorizontal: 6, backgroundColor: many ? c.text : c.sunken }}>
          <Txt v="display" num style={{ color: many ? c.card : c.text, fontSize: 32 * z, lineHeight: 42 * z }}>{i.quantity}</Txt>
        </View>
        <View style={{ flex: 1, paddingTop: 2 }}>
          <Txt v="title" translate="no" style={{ fontSize: 27 * z, lineHeight: 36 * z }}>{i.name}</Txt>
          {options ? <Txt v="strong" color="primary" translate="no" style={{ fontSize: 20 * z, lineHeight: 28 * z }}>{options}</Txt> : null}
          {i.comboBreakdown?.map((p, n) => <Txt key={n} v="strong" translate="no" style={{ fontSize: 20 * z, lineHeight: 28 * z }}>{`${p.qty * i.quantity} × ${p.name}`}</Txt>)}
          {i.isFreebie && <Badge text="Free gift" icon="gift" tone="success" />}
        </View>
      </View>
      {i.notes?.trim() ? <NoteBox text={i.notes.trim()} z={z} /> : null}
    </View>
  );
}

function PrintButton({ order, wide }: { order: Order; wide?: boolean }) {
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const print = async () => {
    setBusy(true);
    try { await printTicket(order); } catch (e) { toast(`Order ${order.code} was not printed. ${saidBy(e)}`, 'danger'); } finally { setBusy(false); }
  };
  return wide ? <Button kind="outline" icon="print" title="Print the ticket" busy={busy} onPress={() => void print()} />
    : <Button kind="outline" icon="print" title="KOT" label={`Print the ticket of order ${order.code}`} busy={busy} onPress={() => void print()} />;
}

function Actions({ order: o, now, onRefuse }: { order: Order; now: number; onRefuse?: (o: Order) => void }) {
  const { busy, held, undo, accept, start, hold, more } = useBoard();
  const { ask } = useFeedback();
  // Lists use a card again for another order: the minutes belong to this one only.
  const [chosen, setChosen] = useRecyclingState<number | null>(null, [o.id, o.status]);
  const sending = busy.has(o.id);
  const before = isBeforeCooking(o) && !!o.suggestedPrepMin;
  const minutes = before ? chosen ?? o.suggestedPrepMin : undefined;
  const wait = held.get(o.id);
  const row = { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm } as const;
  if (wait) {
    return (
      <View style={{ gap: space.sm }} accessibilityLiveRegion="polite">
        <Txt v="strong">{wait === 'ready' ? 'Food ready is sent in a moment' : 'This is sent in a moment'}</Txt>
        <Button main kind="outline" icon="arrow-undo" title="Undo" label={`Undo for order ${o.code}`} onPress={() => undo(o.id)} />
      </View>
    );
  }
  const done = completionLabel(o);
  const finish = async () => {
    if (!needsRider(o)) return hold(o, 'complete');
    const yes = await ask({ title: `Order ${o.code}`, body: 'Has your own staff handed this order to the customer? It will be marked delivered and taken off the riders’ list.', yes: 'Yes, it is delivered', no: 'No' });
    if (yes !== null) hold(o, 'complete');
  };
  return (
    <View style={{ gap: space.sm }}>
      {before && minutes ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
          <IconButton icon="remove-circle" tone="primary" label={`Less time for order ${o.code}`} onPress={() => setChosen(Math.max(PREP_MIN, minutes - PREP_STEP))} />
          <View style={{ flex: 1, alignItems: 'center' }} accessible accessibilityLiveRegion="polite">
            <Txt v="small" color="muted" style={{ textAlign: 'center' }}>Food ready in</Txt>
            <Txt v="title" num>{`${minutes} min`}</Txt>
          </View>
          <IconButton icon="add-circle" tone="primary" label={`More time for order ${o.code}`} onPress={() => setChosen(Math.min(PREP_MAX, minutes + PREP_STEP))} />
        </View>
      ) : null}
      {isCooking(o) && <Due order={o} now={now} />}
      {o.status === 'RECEIVED' && <Button main kind="success" icon="checkmark" title="Accept" label={`Accept order ${o.code}`} busy={sending} onPress={() => accept(o, minutes)} />}
      {o.status === 'ACCEPTED' && <Button main icon="flame" title="Start preparing" label={`Start preparing order ${o.code}`} busy={sending} onPress={() => start(o, minutes)} />}
      {o.status === 'PREPARING' && <Button main kind="success" icon="bag-check" title="Food ready" label={`Food ready for order ${o.code}`} busy={sending} onPress={() => hold(o, 'ready')} />}
      {o.status === 'READY' && needsRider(o) && <Txt v="strong" color="muted">{hasRider(o) ? 'A rider is coming for it' : 'Waiting for a rider'}</Txt>}
      {done ? <Button kind={needsRider(o) ? 'outline' : 'success'} icon="checkmark-done" title={done} label={`${done}: ${o.code}`} busy={sending} style={needsRider(o) ? undefined : { minHeight: TOUCH_MAIN }} onPress={() => void finish()} /> : null}
      <View style={row}>
        {isCooking(o) && ([5, 10] as const).map((m) => <Button key={m} kind="outline" title={`+${m} min`} label={`Add ${m} minutes to order ${o.code}`} disabled={sending} style={{ flex: 1, minWidth: 84 }} onPress={() => more(o, m)} />)}
        {o.status === 'RECEIVED' && onRefuse && <Button kind="outline" icon="close" title="Refuse" label={`Refuse order ${o.code}`} disabled={sending} style={{ flexGrow: 1 }} onPress={() => onRefuse(o)} />}
        <PrintButton order={o} />
      </View>
    </View>
  );
}

function Due({ order: o, now }: { order: Order; now: number }) {
  const due = o.estimatedReadyAt;
  const late = !!due && Date.parse(due) <= now;
  return <Txt v="heading" color={late ? 'danger' : 'text'}>{!due ? 'No ready time set' : late ? `Was due ${clock(due)}. Need more time?` : `Ready by ${clock(due)}`}</Txt>;
}
