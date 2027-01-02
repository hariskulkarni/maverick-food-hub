/** What a restaurant can do with an order, with the website's rules, confirmations and words. One hook serves the board and the order's page. */
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Button, Field, Row, Sheet, Skeleton, Txt, useFeedback } from '@/components/ui';
import { alertHandled } from '@/lib/alerts';
import { api, ApiError } from '@/lib/api';
import { clock } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { space } from '@/lib/theme';
import { changed, useLoad } from '@/lib/use-load';
import {
  CANCEL_REASONS, canReject, freeGift, isBeforeCooking, isCooking, needsRider, nextStep, OWN_DELIVERY_CONFIRM, PREP_CHOICES, refundText, type Order,
} from '@/lib/orders';

interface Moved { status: string; estimatedReadyAt?: string | null; refund?: 'NONE' | 'STARTED' | 'REVIEW' }
interface Rider { riderId: string; riderName: string; distanceKm: number | null; currentLoad: number; rating: number }
type Panel = { kind: 'cancel' | 'rider' | 'prep'; order: Order } | null;

/** `patch` shows the server's answer at once; `reload` fetches the rest. */
export function useOrderActions({ patch, reload }: { patch: (id: string, change: Partial<Order>) => void; reload: () => Promise<void> }) {
  const { ask, toast } = useFeedback();
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [panel, setPanel] = useState<Panel>(null);
  /** Minutes chosen before cooking starts; an untouched order uses the suggested ones. */
  const [prep, setPrep] = useState<Record<string, number>>({});
  const close = () => setPanel(null);

  /** One call at a time for each order. */
  async function run(o: Order, call: () => Promise<void>): Promise<void> {
    if (busy[o.id]) return;
    setBusy((b) => ({ ...b, [o.id]: true }));
    try { await call(); } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Flavrly could not do this. Try again.', 'danger');
    } finally {
      setBusy((b) => ({ ...b, [o.id]: false }));
      changed('orders');
      void reload();
    }
  }
  const move = (o: Order, status: string, note?: string) => run(o, async () => {
    const r = await api<Moved>(`/api/admin/orders/${o.id}/transition`, { json: { status, note, prepMinutes: isBeforeCooking(o) ? prep[o.id] : undefined } });
    alertHandled(o.id);
    patch(o.id, { status: r.status, estimatedReadyAt: r.estimatedReadyAt });
    if (r.refund === 'STARTED') toast('Order cancelled. The customer’s refund has started.');
    else if (r.refund === 'REVIEW') toast('Order cancelled. Flavrly will review the customer’s refund. No money has been sent back yet.', 'info');
    else haptic.done();
  });

  async function next(o: Order) {
    const step = nextStep(o);
    if (!step) return;
    if (step.to === 'FOOD_READY') {
      await run(o, async () => {
        const r = await api<{ status: string }>(`/api/admin/orders/${o.id}/food-ready`, { method: 'POST' });
        patch(o.id, { status: r.status });
        haptic.done();
      });
      return;
    }
    if (step.to === 'DELIVERED') {
      const body = needsRider(o) ? OWN_DELIVERY_CONFIRM : o.pickupCode && o.fulfillmentType === 'PICKUP' ? `Pickup code: ${o.pickupCode}` : undefined;
      if ((await ask({ title: `${step.label}?`, body, yes: step.label })) === null) return;
    }
    await move(o, step.to);
  }
  async function reject(o: Order) {
    if ((await ask({ title: `Reject order ${o.code}?`, body: refundText(o), yes: 'Reject order', no: 'Keep order', danger: true })) !== null) await move(o, 'CANCELLED_BY_RESTAURANT', 'Rejected by restaurant');
  }
  async function removeGift(o: Order) {
    if ((await ask({ title: 'Remove the free gift from this order?', body: freeGift(o)?.name, yes: 'Remove gift', danger: true })) === null) return;
    await run(o, async () => {
      await api(`/api/admin/orders/${o.id}/freebie`, { method: 'DELETE' });
      patch(o.id, { items: o.items.filter((i) => !i.isFreebie) });
      toast('Gift removed');
    });
  }
  const addTime = (o: Order, addMinutes: 5 | 10) => run(o, async () => {
    const r = await api<{ estimatedReadyAt: string }>(`/api/admin/orders/${o.id}/prep-time`, { json: { addMinutes } });
    patch(o.id, { estimatedReadyAt: r.estimatedReadyAt });
    toast(`Order ${o.code}: the customer now sees ${clock(r.estimatedReadyAt)}`);
  });

  /** The buttons of the next step, in thumb reach. */
  function buttons(o: Order): ReactNode {
    const step = nextStep(o);
    const wait = !!busy[o.id];
    const minutes = prep[o.id] ?? o.suggestedPrepMin;
    if (!step && !isCooking(o)) return null;
    return (
      <>
        {isBeforeCooking(o) && minutes ? <Button kind="soft" icon="timer-outline" title={`Food ready in ${minutes} min`} disabled={wait} onPress={() => setPanel({ kind: 'prep', order: o })} style={{ minHeight: 48 }} /> : null}
        {isCooking(o) && (
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            {([5, 10] as const).map((m) => <Button key={m} kind="soft" title={`+${m} min`} disabled={wait} onPress={() => void addTime(o, m)} style={{ flex: 1, minHeight: 48 }} />)}
          </View>
        )}
        {step && (
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            {canReject(o) && <Button kind="outline" icon="close" title="Reject" disabled={wait} onPress={() => void reject(o)} style={{ flex: 1 }} />}
            <Button kind={step.to === 'ACCEPTED' || step.to === 'FOOD_READY' ? 'success' : step.to === 'DELIVERED' && needsRider(o) ? 'outline' : 'primary'} icon="checkmark"
              title={step.label} busy={wait} onPress={() => void next(o)} style={{ flex: 2 }} />
          </View>
        )}
      </>
    );
  }

  const sheets = (
    <>
      <Sheet open={panel?.kind === 'prep'} onClose={close} title="Food ready in">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {PREP_CHOICES.map((m) => {
            const on = panel && m === (prep[panel.order.id] ?? panel.order.suggestedPrepMin);
            return <Button key={m} kind={on ? 'primary' : 'outline'} title={`${m} min`} style={{ minWidth: 92, flexGrow: 1 }} onPress={() => { if (panel) setPrep((p) => ({ ...p, [panel.order.id]: m })); close(); }} />;
          })}
        </View>
      </Sheet>
      {panel?.kind === 'cancel' && <CancelSheet order={panel.order} onClose={close} onCancel={(reason) => { close(); void move(panel.order, 'CANCELLED_BY_RESTAURANT', reason); }} />}
      {panel?.kind === 'rider' && <RiderSheet order={panel.order} busy={!!busy[panel.order.id]} onClose={close} run={async (call) => { await run(panel.order, call); close(); }} />}
    </>
  );
  return {
    busy, buttons, sheets, removeGift,
    cancel: (order: Order) => setPanel({ kind: 'cancel', order }),
    chooseRider: (order: Order) => setPanel({ kind: 'rider', order }),
  };
}

const OTHER = 'Other';
function CancelSheet({ order, onClose, onCancel }: { order: Order; onClose: () => void; onCancel: (reason: string) => void }) {
  const [choice, setChoice] = useState('');
  const [other, setOther] = useState('');
  const reason = choice === OTHER ? other.trim() : choice;
  return (
    <Sheet open onClose={onClose} title={`Cancel order ${order.code}?`}>
      <Txt v="strong">{refundText(order)}</Txt>
      <Txt color="muted">This cannot be undone. The customer sees the reason.</Txt>
      {[...CANCEL_REASONS, OTHER].map((r) => <Button key={r} kind={r === choice ? 'soft' : 'outline'} icon={r === choice ? 'radio-button-on' : 'radio-button-off'} title={r} style={{ justifyContent: 'flex-start' }} onPress={() => setChoice(r)} />)}
      {choice === OTHER && <Field label="Write the reason" value={other} onChangeText={setOther} maxLength={200} multiline autoFocus />}
      <Button kind="danger" title="Cancel order" disabled={!reason} onPress={() => { haptic.warn(); onCancel(reason); }} />
      <Button kind="plain" title="Keep order" onPress={onClose} />
    </Sheet>
  );
}

function RiderSheet({ order, busy, onClose, run }: { order: Order; busy: boolean; onClose: () => void; run: (call: () => Promise<void>) => Promise<void> }) {
  const { toast } = useFeedback();
  const load = useLoad<Rider[]>(`/api/admin/orders/${order.id}/suggest-riders`, { everyMs: 15_000, on: 'riders' });
  const give = (r: Rider) => run(async () => {
    await api(`/api/admin/orders/${order.id}/assign`, { json: { riderId: r.riderId } });
    toast(`Assigned to ${r.riderName}`);
  });
  return (
    <Sheet open onClose={onClose} title="Choose a rider" busy={busy}>
      {load.loading && <Skeleton height={60} count={3} />}
      {load.error && <><Txt color="danger">{load.error.message}</Txt><Button kind="outline" icon="refresh" title="Try again" busy={load.refreshing} onPress={() => void load.refresh()} /></>}
      {load.data?.length === 0 && <Txt color="muted">No riders online for this branch right now.</Txt>}
      {load.data?.map((r) => (
        <View key={r.riderId} style={{ gap: space.xs }}>
          <Row raw icon="bicycle" title={r.riderName} right={<Button small style={{ minHeight: 48 }} title="Assign" disabled={busy} onPress={() => void give(r)} />} />
          <Txt v="small" color="muted">{`${r.distanceKm === null ? 'Distance unknown' : `~${r.distanceKm} km`} · load ${r.currentLoad} · ${r.rating.toFixed(1)} stars`}</Txt>
        </View>
      ))}
      {!!load.data?.length && (
        <Button kind="soft" icon="flash" title="Auto-assign best" busy={busy} onPress={() => void run(async () => {
          await api(`/api/admin/orders/${order.id}/auto-assign`, { method: 'POST' });
          toast('Auto-assigned');
        })} />
      )}
    </Sheet>
  );
}
