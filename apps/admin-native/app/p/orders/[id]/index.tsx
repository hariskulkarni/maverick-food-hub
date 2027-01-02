import { useState } from 'react';
import { Linking, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { OrderDetailBody, Section } from '@/components/orders';
import { useLive } from '@/components/orders/use-live';
import { confirmIdentity } from '@/components/platform/hooks';
import { canMarkDelivered, cancelResult, isClosed, refundState } from '@/components/platform/rules';
import { Badge, Button, Row, Screen, Txt, useFeedback } from '@/components/ui';
import { api, API_BASE, ApiError } from '@/lib/api';
import { dayClock } from '@/lib/format';
import { exact, type Order } from '@/lib/orders';
import { useSession } from '@/lib/session';
import { radius, space } from '@/lib/theme';
import { changed, useLoad } from '@/lib/use-load';

type Rider = { id: string; vehicleNumber?: string | null; user: { name: string | null; phone: string | null } };
interface PlatformOrder extends Omit<Order, 'assignment' | 'payments' | 'feedback'> {
  branch: { name: string; restaurant: { id: string; name: string } };
  assignment?: { status: string; earningsAmt: string; tipAmt: string; deliveryPhotoUrl: string | null; rider: Rider } | null;
  payments: { id: string; method: string; status: string; amount: string; providerName: string | null; providerRef: string | null }[];
  refunds: { id: string; amount: string; status: string; destination: string; reason: string | null; createdAt: string; paymentId: string | null }[];
}
interface Call { id: string; status: string; durationSec: number | null; createdAt: string; failureReason: string | null; rider: { name: string | null } }
const CALL: Record<string, string> = { REQUESTED: 'Requested', QUEUED: 'Ringing rider', IN_PROGRESS: 'In progress', COMPLETED: 'Connected', BUSY: 'Busy', NO_ANSWER: 'No answer', FAILED: 'Failed', CANCELED: 'Cancelled' };
const MONEY: Record<string, { text: string; tone: 'success' | 'danger' | 'warning' | 'neutral' }> = {
  CAPTURED: { text: 'Paid', tone: 'success' }, FAILED: { text: 'Failed', tone: 'danger' }, REFUNDED: { text: 'Refunded', tone: 'neutral' }, PENDING: { text: 'Waiting', tone: 'warning' }, AUTHORIZED: { text: 'Not confirmed yet', tone: 'warning' },
};
const call = (phone: string) => void Linking.openURL(`tel:${phone}`).catch(() => {});

export default function PlatformOrderPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { me } = useSession();
  const { ask, toast } = useFeedback();
  // Closing, refunding and the call log are for the super admin, as on the website.
  const manage = me?.role === 'SUPER_ADMIN';
  const load = useLoad<PlatformOrder>(`/api/platform/orders/${id}`, { everyMs: 15_000, on: 'orders' });
  const feedback = useLoad<{ rows: NonNullable<Order['feedback']>[] }>(`/api/platform/feedback?orderId=${id}`, { everyMs: 60_000, on: 'support' });
  const calls = useLoad<{ calls: Call[] }>(manage ? `/api/platform/telephony/calls?orderId=${id}` : null, { everyMs: 30_000 });
  useLive(manage ? `order:${id}` : null, load.reload);
  const [busy, setBusy] = useState<'CANCEL' | 'DELIVERED' | null>(null);
  const o = load.data;
  const a = o?.assignment;

  const close = async (action: 'CANCEL' | 'DELIVERED') => {
    const reason = await ask({
      title: action === 'CANCEL' ? `Cancel order ${o!.code}?` : `Mark order ${o!.code} delivered?`,
      body: `${o!.branch.restaurant.name}, ${exact(o!.total)}. ${action === 'CANCEL' ? 'If the customer has paid, they are refunded.' : 'On a cash order the rider is recorded as holding the cash.'} This cannot be undone.`,
      yes: action === 'CANCEL' ? 'Cancel the order' : 'Mark delivered', no: 'Go back', danger: true,
      reason: { label: 'Reason (the customer can see it)', min: 3, max: 300 },
    });
    if (reason === null) return;
    const refused = await confirmIdentity(action === 'CANCEL' ? 'Cancel this order' : 'Mark delivered');
    if (refused !== null) { if (refused) toast(refused, 'danger'); return; }
    setBusy(action);
    try {
      const r = await api<{ refund?: string }>(`/api/platform/orders/${id}/close`, { json: { action, reason }, timeoutMs: 60_000 });
      toast(action === 'DELIVERED' ? 'Marked delivered.' : cancelResult(r.refund), r.refund === 'REVIEW' ? 'info' : 'success');
    } catch (e) {
      const x = e as ApiError;
      toast(x.status === 0 || x.status >= 500 ? 'We could not confirm this. Check the status before you try again.' : x.message, 'danger');
    } finally {
      changed('orders', 'money');
      await load.reload();
      setBusy(null);
    }
  };

  return (
    <Screen title={o?.code ?? 'Order'} sub={o && `${o.branch.restaurant.name} · ${o.branch.name}`} back load={load}
      footer={manage && o && !isClosed(o.status) && (
        <>
          {canMarkDelivered(o.status) && <Button title="Mark delivered" icon="checkmark-done" busy={busy === 'DELIVERED'} disabled={!!busy} onPress={() => close('DELIVERED')} />}
          <Button title="Cancel this order" icon="close" kind={canMarkDelivered(o.status) ? 'outline' : 'danger'} busy={busy === 'CANCEL'} disabled={!!busy} onPress={() => close('CANCEL')} />
        </>
      )}>
      {o && (
        <>
          <OrderDetailBody
            order={{ ...o, feedback: feedback.data ? feedback.data.rows[0] ?? null : undefined }}
            riderAction={a && (
              <>
                <Txt v="small" color="muted">{`Earns ${exact(Number(a.earningsAmt) - Number(a.tipAmt))}`}</Txt>
                {a.rider.user.phone ? <Button kind="soft" icon="call" title="Call the rider" onPress={() => call(a.rider.user.phone!)} /> : null}
                {!isClosed(o.status) && <Button kind="outline" icon="map" title="See on the map" onPress={() => router.navigate({ pathname: '/p/live', params: { rider: a.rider.id, t: String(Date.now()) } })} />}
                {a.deliveryPhotoUrl ? <Image source={new URL(a.deliveryPhotoUrl, API_BASE).href} accessibilityLabel="Photo of the delivery" contentFit="cover" style={{ width: '100%', height: 200, borderRadius: radius.md }} /> : null}
              </>
            )} />

          <Section title="Payments">
            {o.payments.length === 0 && <Txt color="muted">No payments recorded.</Txt>}
            {o.payments.map((p) => (
              <View key={p.id} style={{ gap: 2, paddingVertical: space.sm }}>
                <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
                  <Txt v="strong" translate="no" style={{ flex: 1 }}>{p.method}</Txt><Txt v="strong" num>{exact(p.amount)}</Txt>
                </View>
                <Badge text={MONEY[p.status]?.text ?? p.status} tone={MONEY[p.status]?.tone} />
                {p.providerRef ?? p.providerName ? <Txt v="small" color="muted" translate="no" selectable>{p.providerRef ?? p.providerName}</Txt> : null}
              </View>
            ))}
          </Section>

          {(o.refunds.length > 0 || manage) && (
            <Section title="Refunds">
              {o.refunds.length === 0 && <Txt color="muted">Nothing was refunded.</Txt>}
              {o.refunds.map((r) => {
                const s = refundState(r.status, r.destination === 'ORIGINAL_PAYMENT' && o.payments.some((p) => p.id === r.paymentId && p.providerName === 'youpi'));
                return (
                  <View key={r.id} style={{ gap: 2, paddingVertical: space.sm }}>
                    <View style={{ flexDirection: 'row', gap: space.sm }}>
                      <Txt v="strong" style={{ flex: 1 }}>{r.destination === 'WALLET' ? 'To wallet' : 'To original payment'}</Txt><Txt v="strong" num>{`−${exact(r.amount)}`}</Txt>
                    </View>
                    <Badge text={s.label} tone={s.tone} />
                    <Txt v="small" color="muted">{dayClock(r.createdAt)}</Txt>
                    {r.reason ? <Txt v="small" translate="no">{r.reason}</Txt> : null}
                  </View>
                );
              })}
              {manage && <Button kind="soft" icon="return-down-back" title="Issue a refund" onPress={() => router.push(`/p/orders/${id}/refund`)} />}
            </Section>
          )}

          {manage && calls.data && (
            <Section title="Calls by the rider">
              {calls.data.calls.length === 0 && <Txt color="muted">No calls yet.</Txt>}
              {calls.data.calls.map((k) => <Row key={k.id} raw title={k.rider.name ?? '—'} sub={[dayClock(k.createdAt), k.durationSec !== null && `${k.durationSec}s`, k.failureReason].filter(Boolean).join(' · ')} right={<Badge text={CALL[k.status] ?? k.status} tone={k.status === 'COMPLETED' ? 'success' : k.status === 'FAILED' ? 'danger' : 'neutral'} />} />)}
            </Section>
          )}
          <Button kind="outline" icon="storefront" title="Open the restaurant" onPress={() => router.push(`/p/restaurants/${o.branch.restaurant.id}`)} />
        </>
      )}
    </Screen>
  );
}
