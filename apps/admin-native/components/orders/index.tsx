/** How an order looks: on a board (OrderCard) and in full (OrderDetailBody). Restaurant and platform screens share them. */
import { useEffect, useState, type ReactNode } from 'react';
import { Linking, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Button, Card, Txt, type IconName } from '@/components/ui';
import { API_BASE } from '@/lib/api';
import { ago, clock, dayClock } from '@/lib/format';
import { radius, space, useTheme, type Tone } from '@/lib/theme';
import {
  exact, freeGift, hasRider, isCooking, isLate, isTestOrder, itemOptions, moneyNeverArrived, needsRider, PAYMENT_LABEL, paymentState, slotText,
  statusLabel, timerText, TYPE_LABEL, type Order, type OrderItem,
} from '@/lib/orders';

/** The time now, renewed every `ms`. Keep it in the smallest component that shows a time. */
export function useNow(ms: number) {
  const [now, set] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => set(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

const STATUS_LOOK: Record<string, [Tone, IconName]> = {
  RECEIVED: ['warning', 'notifications'], ACCEPTED: ['primary', 'checkmark'], PREPARING: ['primary', 'flame'], READY: ['info', 'bag-check'],
  DELIVERED: ['success', 'checkmark-done'], DELIVERY_FAILED: ['danger', 'alert-circle'], PAYMENT_FAILED: ['danger', 'card'], PAYMENT_PENDING: ['warning', 'card'],
  DELIVERY_OTP_FAILED: ['danger', 'alert-circle'], CUSTOMER_UNREACHABLE: ['danger', 'alert-circle'],
  REFUND_PENDING: ['warning', 'return-down-back'], REFUND_INITIATED: ['warning', 'return-down-back'], REFUNDED: ['neutral', 'return-down-back'],
};
export function StatusBadge({ status, type }: { status: string; type?: string | null }) {
  const [tone, icon] = STATUS_LOOK[status] ?? (status.startsWith('CANCELLED') ? ['danger', 'close'] as const : ['info', 'bicycle'] as const);
  return <Badge text={statusLabel(status, type)} tone={tone} icon={icon} />;
}
const TYPE_ICON: Record<string, IconName> = { DELIVERY: 'bicycle', PICKUP: 'bag-handle', DINE_IN: 'restaurant' };
export const TypeBadge = ({ type }: { type?: string | null }) => <Badge text={TYPE_LABEL[type ?? 'DELIVERY'] ?? type ?? ''} icon={TYPE_ICON[type ?? 'DELIVERY']} />;
export function PaymentBadge({ order }: { order: Order }) {
  const s = paymentState(order);
  return <Badge text={PAYMENT_LABEL[s]} tone={s === 'PAID' || s === 'WALLET' ? 'success' : s === 'CASH' ? 'warning' : s === 'REFUNDED' ? 'neutral' : 'danger'} icon={s === 'CASH' ? 'cash' : s === 'PAID' ? 'checkmark-circle' : 'card'} />;
}

/** How long a new order has been waiting for an answer. */
function WaitTimer({ since }: { since: string }) {
  const { c } = useTheme();
  const wait = useNow(1000) - new Date(since).getTime();
  const text = timerText(wait);
  return (
    <View accessible accessibilityLabel={`Waiting ${Math.floor(wait / 60_000)} min`} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Ionicons name="time" size={18} color={c.warning} />
      <Txt v="heading" num color="warning">{text}</Txt>
    </View>
  );
}
/** The ready time the customer sees, or that it has passed. */
export function ReadyLine({ order }: { order: Order }) {
  const now = useNow(15_000);
  if (!isCooking(order)) return null;
  const late = isLate(order, now);
  const due = order.estimatedReadyAt;
  return <Txt v="strong" color={late ? 'danger' : 'muted'}>{!due ? 'No ready time set' : late ? `Was due ${clock(due)}` : `Ready by ${clock(due)}`}</Txt>;
}
function riderText(o: Order) {
  if (!hasRider(o)) return o.status === 'READY' && needsRider(o) ? 'Waiting for a rider to pick this up' : null;
  const s = o.assignment!.status;
  return s === 'PICKED_UP' ? 'Picked it up' : s === 'ACCEPTED' ? 'Is coming to collect it' : 'Was asked and has not accepted yet';
}
function Note({ text }: { text: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: space.sm, backgroundColor: c.warningSoft, borderRadius: radius.sm, padding: space.md }}>
      <Ionicons name="warning" size={18} color={c.warning} accessibilityLabel="Customer note" />
      <Txt v="strong" color="warning" translate="no" style={{ flex: 1 }}>{text}</Txt>
    </View>
  );
}
const Wrap = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' }}>{children}</View>;

function Badges({ o, status = true }: { o: Order; status?: boolean }) {
  return (
    <Wrap>
      {status && <StatusBadge status={o.status} type={o.fulfillmentType} />}
      <TypeBadge type={o.fulfillmentType} />
      <PaymentBadge order={o} />
      {isTestOrder(o) && <Badge text="Test" tone="warning" icon="flask" />}
      {o.source === 'PHONE' && <Badge text="Phone" tone="info" icon="call" />}
      {o.scheduledFor && <Badge text={slotText(o.scheduledFor)} tone="info" icon="calendar" />}
    </Wrap>
  );
}

/** One order on a board. `actions` are the buttons under it; `place` shows where it was ordered. */
export function OrderCard({ order: o, onPress, actions, place }: { order: Order; onPress: () => void; actions?: ReactNode; place?: string | null }) {
  const { c } = useTheme();
  const rider = riderText(o);
  const gift = freeGift(o);
  return (
    <Card style={{ padding: 0, gap: 0, overflow: 'hidden', ...(o.status === 'RECEIVED' ? { borderColor: c.warning, borderWidth: 2 } : {}) }}>
      <Card onPress={onPress} label={`Order ${o.code}, ${statusLabel(o.status, o.fulfillmentType)}, ${exact(o.total)}`} style={{ borderWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <View style={{ flex: 1 }}>
            <Txt v="heading" translate="no">{o.code}</Txt>
            {place ? <Txt v="small" color="muted" translate="no">{place}</Txt> : null}
          </View>
          {o.status === 'RECEIVED' ? <WaitTimer since={o.placedAt} /> : <Txt v="small" color="muted">{ago(o.placedAt)}</Txt>}
        </View>
        <Badges o={o} />
        {o.items.length > 0 && <Txt translate="no" numberOfLines={4}>{o.items.map((i) => `${i.quantity}× ${i.name}${itemOptions(i) ? ` (${itemOptions(i)})` : ''}${i.notes ? ` “${i.notes}”` : ''}`).join(', ')}</Txt>}
        {o.customerNotes ? <Note text={o.customerNotes} /> : null}
        {gift && <Wrap><Badge text="Free gift" tone="success" icon="gift" /><Txt v="small" translate="no">{gift.name}</Txt></Wrap>}
        <ReadyLine order={o} />
        {rider && (
          <Wrap>
            <Ionicons name="bicycle" size={18} color={c.muted} />
            {hasRider(o) && o.assignment?.rider?.user.name ? <Txt v="strong" translate="no">{o.assignment.rider.user.name}</Txt> : null}
            <Txt v="small" color="muted" style={{ flexShrink: 1 }}>{rider}</Txt>
          </Wrap>
        )}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Txt v="small" color="muted" translate="no" numberOfLines={1} style={{ flex: 1 }}>{[o.customer.name ?? o.customer.phone, o.address && `${o.address.line1}, ${o.address.city}`].filter(Boolean).join(' · ')}</Txt>
          <Txt v="heading" num>{exact(o.total)}</Txt>
        </View>
      </Card>
      {actions ? <View style={{ paddingHorizontal: space.lg, paddingBottom: space.lg, gap: space.sm }}>{actions}</View> : null}
    </Card>
  );
}

// ── Detail ──────────────────────────────────────────────────────────────────
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return <Card><Txt v="heading" accessibilityRole="header">{title}</Txt>{children}</Card>;
}
function Line({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', gap: space.md }}>
      <Txt v={bold ? 'heading' : 'body'} color={bold ? 'text' : 'muted'} style={{ flex: 1 }}>{label}</Txt>
      <Txt v={bold ? 'heading' : 'body'} num>{value}</Txt>
    </View>
  );
}
function Item({ i }: { i: OrderItem }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: space.md, paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: c.border }}>
      <Txt v="heading" num>{`${i.quantity}×`}</Txt>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt v="strong" translate="no">{i.name}</Txt>
        {itemOptions(i) ? <Txt v="small" translate="no">{itemOptions(i)}</Txt> : null}
        {i.isFreebie && <Badge text="Free gift" tone="success" icon="gift" />}
        {i.notes ? <Note text={i.notes} /> : null}
      </View>
      <Txt num>{exact(Number(i.unitPrice) * i.quantity)}</Txt>
    </View>
  );
}
function Stars({ label, value }: { label: string; value: number | null }) {
  const { c } = useTheme();
  return (
    <View accessible accessibilityLabel={value === null ? `${label}: no rating` : `${label}: ${value} of 5`} style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Txt color="muted" style={{ flex: 1 }}>{label}</Txt>
      {value === null ? <Txt color="muted">—</Txt> : [1, 2, 3, 4, 5].map((n) => <Ionicons key={n} name={n <= value ? 'star' : 'star-outline'} size={18} color={c.warning} />)}
    </View>
  );
}
const TAG: Record<string, string> = {
  MISSING_ITEM: 'Missing item', WRONG_ITEM: 'Wrong item', COLD_FOOD: 'Cold food', PACKAGING_ISSUE: 'Packaging issue',
  FOOD_QUALITY: 'Food quality', LATE_DELIVERY: 'Late delivery', RIDER_BEHAVIOR: 'Rider behaviour',
};
const open = (url: string) => void Linking.openURL(url).catch(() => {});

/** Everything about an order. Parts without data are left out, so a screen shows only what its server answer has. */
export function OrderDetailBody({ order: o, riderAction }: { order: Order; /** A button in the rider's part. */ riderAction?: ReactNode }) {
  const { c } = useTheme();
  const less: [string, Order['total'] | undefined][] = [
    ['Discount', o.discountAmount], ['Wallet', o.walletApplied], ['Loyalty', o.loyaltyApplied], ['Signup bonus', o.signupBonusApplied],
  ];
  const address = o.address && [o.address.line1, [o.address.city, o.address.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const rider = o.assignment?.rider;
  const waiting = riderText(o);
  return (
    <>
      <Card>
        <Badges o={o} />
        <Txt color="muted">{dayClock(o.placedAt)}</Txt>
        {o._label ? <Txt v="small" color="muted" translate="no">{`${o._label.restaurantName} · ${o._label.branchName}`}</Txt> : null}
        {o.tableName ? <Txt v="strong">{`Table ${o.tableName}`}</Txt> : null}
        {o.fulfillmentType === 'PICKUP' && o.pickupCode ? <Txt v="title" num>{`Pickup code: ${o.pickupCode}`}</Txt> : null}
        {o.cancelReason ? <><Txt v="small" color="muted">Why it was cancelled</Txt><Txt>{o.cancelReason}</Txt></> : null}
        {moneyNeverArrived(o) && <Txt v="strong" color="danger">The money for this order has not arrived. Do not cook it.</Txt>}
        <ReadyLine order={o} />
      </Card>

      <Section title="Items">
        {o.customerNotes ? <Note text={o.customerNotes} /> : null}
        {o.items.map((i) => <Item key={i.id} i={i} />)}
      </Section>

      <Section title="Payment">
        <Line label="Subtotal" value={exact(o.subtotal)} />
        {less.map(([label, v]) => (Number(v) > 0 ? <Line key={label} label={label} value={`−${exact(v!)}`} /> : null))}
        {o.taxAmount !== undefined && <Line label="Tax" value={exact(o.taxAmount)} />}
        {Number(o.packagingFee) > 0 && <Line label="Restaurant Packaging" value={exact(o.packagingFee!)} />}
        {o.deliveryFee !== undefined && (needsRider(o) || Number(o.deliveryFee) > 0) && <Line label="Delivery" value={exact(o.deliveryFee)} />}
        {Number(o.reservationDepositApplied) > 0 && <Line label="Table deposit" value={`−${exact(o.reservationDepositApplied!)}`} />}
        <Line label="Total" value={exact(o.total)} bold />
        <PaymentBadge order={o} />
      </Section>

      <Section title="Customer">
        <Txt v="strong" translate="no">{o.customer.name ?? o.customer.phone ?? '—'}</Txt>
        {address ? <Txt translate="no" selectable>{address}</Txt> : null}
        <Wrap>
          {o.customer.phone ? <Button small kind="soft" icon="call" title={`Call ${o.customer.phone}`} style={{ minHeight: 48 }} onPress={() => open(`tel:${o.customer.phone}`)} /> : null}
          {address ? <Button small kind="soft" icon="navigate" title="Open in maps" style={{ minHeight: 48 }} onPress={() => open(`geo:0,0?q=${encodeURIComponent(address)}`)} /> : null}
        </Wrap>
      </Section>

      {(rider || waiting || riderAction) && (
        <Section title="Rider">
          {rider ? <Txt v="strong" translate="no">{[rider.user.name, rider.vehicleNumber].filter(Boolean).join(' · ')}</Txt> : null}
          {waiting ? <Txt color="muted">{waiting}</Txt> : null}
          {riderAction}
        </Section>
      )}

      {o.statusEvents && (
        <Section title="Status timeline">
          {o.statusEvents.map((e, n) => (
            <View key={n} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <Ionicons name={n === o.statusEvents!.length - 1 ? 'radio-button-on' : 'checkmark-circle'} size={18} color={c.primary} />
              <Txt style={{ flex: 1 }}>{statusLabel(e.status)}</Txt>
              <Txt color="muted" num>{clock(e.createdAt)}</Txt>
            </View>
          ))}
        </Section>
      )}

      {o.feedback !== undefined && (
        <Section title="Customer feedback">
          {!o.feedback ? <Txt color="muted">No feedback yet.</Txt> : (
            <>
              <Stars label="Food" value={o.feedback.foodRating} />
              <Stars label="Overall" value={o.feedback.overallRating} />
              {o.feedback.issueTags.length > 0 && <Wrap>{o.feedback.issueTags.map((t) => <Badge key={t} text={TAG[t] ?? t} tone="warning" />)}</Wrap>}
              {o.feedback.comment ? <Txt translate="no">{`“${o.feedback.comment}”`}</Txt> : null}
              {o.feedback.imageUrl ? <Image source={new URL(o.feedback.imageUrl, API_BASE).href} accessibilityLabel="Photo from the customer" contentFit="cover" style={{ width: '100%', height: 180, borderRadius: radius.md }} /> : null}
            </>
          )}
        </Section>
      )}
    </>
  );
}
