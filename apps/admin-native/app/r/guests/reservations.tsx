import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { Note } from '@/components/menu/parts';
import { call } from '@/components/riders/parts';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { Badge, Button, Card, Chips, Empty, IconButton, Screen, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { clock, day, money } from '@/lib/format';
import { bookingActions, type Booking, type BookingAction, type BookingStatus } from '@/lib/guests';
import { saidBy } from '@/lib/menu';
import { space, useTheme, type Tone } from '@/lib/theme';
import { changed, useLoad } from '@/lib/use-load';

interface Bookings { noBranch: boolean; dineInEnabled: boolean; showBranch: boolean; upcoming: Booking[]; past: Booking[] }
const LOOK: Record<BookingStatus, { label: string; tone: Tone }> = {
  PENDING: { label: 'Pending', tone: 'warning' }, CONFIRMED: { label: 'Confirmed', tone: 'primary' }, SEATED: { label: 'Seated', tone: 'info' },
  COMPLETED: { label: 'Completed', tone: 'success' }, CANCELLED: { label: 'Cancelled', tone: 'neutral' }, NO_SHOW: { label: 'No-show', tone: 'danger' },
};
const WORD: Record<BookingAction, { title: string; kind: 'primary' | 'outline' | 'plain' }> = {
  confirm: { title: 'Confirm', kind: 'primary' }, seat: { title: 'Seat', kind: 'primary' }, complete: { title: 'Complete', kind: 'primary' },
  deposit: { title: 'Deposit received', kind: 'outline' }, noshow: { title: 'No-show', kind: 'outline' }, cancel: { title: 'Cancel booking', kind: 'plain' },
};

export default function Reservations() {
  const { c } = useTheme();
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const load = useLoad<Bookings>('/api/app/admin/guests/reservations', { everyMs: 30_000, on: 'bookings' });
  const d = load.data;
  const [when, setWhen] = useState<'upcoming' | 'past'>('upcoming');
  const [state, setState] = useState<BookingStatus | 'ALL'>('ALL');
  const [busy, setBusy] = useState<string | null>(null);
  const all = d?.[when] ?? [];
  const rows = all.filter((b) => state === 'ALL' || b.status === state);

  useQuickActions([
    { icon: 'time', label: 'Waiting for your answer', onPress: () => { setWhen('upcoming'); setState('PENDING'); } },
    { icon: 'grid', label: 'Tables', onPress: () => router.push('/r/guests/tables') },
  ]);

  async function act(b: Booking, action: BookingAction) {
    let reason: string | undefined;
    if (action === 'cancel') {
      const typed = await ask({
        title: `Cancel reservation ${b.code}?`, yes: 'Cancel booking', no: 'Keep it', danger: true, reason: { label: 'Reason (optional)', min: 0, max: 500 },
        body: b.depositPaid && b.depositAmount > 0 ? `This guest paid a ${money(b.depositAmount)} deposit. Flavrly does not send it back: return it to the guest yourself.` : undefined,
      });
      if (typed === null) return;
      reason = typed || undefined;
    }
    if (action === 'deposit' && (await ask({ title: `Have you received the ${money(b.depositAmount)} deposit for ${b.code}?`, body: "Take it off the guest's dine-in bill when they pay.", yes: 'Yes, received', no: 'Not yet' })) === null) return;
    if (action === 'noshow' && (await ask({ title: `Mark ${b.code} as a no-show?`, body: 'The guest did not come. This closes the booking.', yes: 'No-show', danger: true })) === null) return;
    setBusy(b.id + action);
    try {
      await api(`/api/admin/reservations/${b.id}`, { method: 'PATCH', json: { action, reason } });
      toast('Reservation updated');
    } catch (e) { toast(saidBy(e), 'danger'); }
    changed('bookings');
    await load.reload();
    setBusy(null);
  }

  return (
    <Screen title="Reservations" sub="Dine-in bookings of all your branches" back load={load} scroll={false}
      top={<>
        <Chips value={when} onChange={setWhen} items={[{ id: 'upcoming', label: 'Today and later', count: d?.upcoming.length }, { id: 'past', label: 'Earlier bookings' }]} />
        <Chips<BookingStatus | 'ALL'> value={state} onChange={setState} items={[{ id: 'ALL', label: 'All' }, ...(Object.keys(LOOK) as BookingStatus[]).map((id) => ({ id, label: LOOK[id].label, count: all.filter((b) => b.status === id).length || undefined }))]} />
      </>}>
      <FlashList data={rows} keyExtractor={(b) => b.id} onScroll={onQuickScroll} extraData={busy} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={d && !d.dineInEnabled && !d.noBranch ? <View style={{ paddingBottom: space.md }}><Note>Dine-in reservations are turned off. You can turn them on in the settings of the restaurant, under Order flow.</Note></View> : null}
        ListEmptyComponent={d?.noBranch
          ? <Empty icon="business-outline" title="No branch yet" body="Add a branch first. Guests book a table at a branch." action={<Button title="Open branches" onPress={() => router.push('/r/branches')} />} />
          : <Empty icon="calendar-outline" title="No reservations" body="Bookings will appear here as customers reserve tables." />}
        renderItem={({ item: b }) => {
          const phone = b.customer?.phone;
          return (
            <Card>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <View style={{ flex: 1 }}>
                  <Txt v="heading">{`${day(b.reservedAt)}, ${clock(b.reservedAt)}`}</Txt>
                  {b.customer?.name ? <Txt v="strong" translate="no">{b.customer.name}</Txt> : <Txt v="strong">Guest</Txt>}
                </View>
                {phone ? <IconButton icon="call-outline" tone="primary" label="Call the guest" onPress={() => call(phone)} /> : null}
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                <Badge {...{ text: LOOK[b.status].label, tone: LOOK[b.status].tone }} />
                {b.depositPaid && <Badge text="Deposit paid" tone="success" icon="checkmark" />}
              </View>
              <Txt>{`${b.partySize} guests, ${b.durationMin} min`}</Txt>
              {b.table ? <Txt color="muted">{`Table ${b.table.name}`}</Txt> : <Txt color="muted">No table</Txt>}
              {d?.showBranch && <Txt color="muted" translate="no">{b.branch.name}</Txt>}
              {b.depositAmount > 0 && !b.depositPaid && <Txt color="muted">{`${money(b.depositAmount)} deposit not paid yet`}</Txt>}
              {b.discountPct > 0 && <Txt color="muted">{`${b.discountPct}% off the bill`}</Txt>}
              {b.customerNotes ? <Txt translate="no">{`“${b.customerNotes}”`}</Txt> : null}
              <Txt v="small" color="muted" translate="no" selectable>{b.code}</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {bookingActions(b).map((a) => <Button key={a} title={WORD[a].title} kind={WORD[a].kind} busy={busy === b.id + a} disabled={!!busy} onPress={() => void act(b, a)} style={{ minHeight: 48, flexGrow: 1 }} small />)}
              </View>
            </Card>
          );
        }} />
    </Screen>
  );
}
