/** The phone order screens that the restaurant's and the assistant's routes share: the list, and one order with its payment. */
import { useEffect, useRef, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { Badge, Button, Card, Chips, Empty, Screen, Skeleton, Txt, useFeedback } from '@/components/ui';
import { Note } from '@/components/menu/parts';
import { useNow } from '@/components/orders';
import { call } from '@/components/riders/parts';
import { api } from '@/lib/api';
import { clock } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { exact, isTestOrder, statusLabel, TYPE_LABEL } from '@/lib/orders';
import {
  canSend, countdown, digitGroups, draftFromDetail, headline, isStarted, isWaiting, newlyPaid, shouldCall, STAGE, whenText, type Detail, type PhoneRow,
} from '@/lib/phone-order';
import { useSession } from '@/lib/session';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';
import { NewOrder } from './new-order';
import { SendPanel } from './send-panel';
import { keepDraft, keptFor, phonePath, phoneSend, said, usePhoneOrders, useTaking, type Taking } from './use';

/** Says it once when an order of the list became paid. */
function usePaidNews(rows: PhoneRow[] | undefined) {
  const { toast } = useFeedback();
  const before = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    if (!rows) return;
    const news = newlyPaid(before.current, rows);
    before.current = new Map(rows.map((r) => [r.id, r.stage]));
    if (news.length) toast(news.map((r) => `${r.code} is paid. The kitchen has it.`).join(' '));
  }, [rows, toast]);
}

/** Loading, refusal, or a restaurant that is gone. Null when the order screens can show. */
function NoPlace({ taking, title }: { taking: Taking; title: string }) {
  return (
    <Screen back title={title} load={taking.load}>
      <Empty icon="storefront-outline" title={taking.assistant ? 'This restaurant does not take orders now' : 'No restaurant is open for you'} body={taking.assistant ? 'Go back and choose another one.' : undefined} />
    </Screen>
  );
}

function OrderRow({ row: r, onPress }: { row: PhoneRow; onPress: () => void }) {
  const now = useNow(isWaiting(r) ? 1000 : 60_000);
  const left = Date.parse(r.expiresAt) - now;
  const urgent = shouldCall(r, now);
  const stage = STAGE[r.stage];
  return (
    <Card onPress={onPress} label={`${r.callerName}, ${stage.label}, ${exact(r.total)}`}>
      <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <Txt v="heading" translate="no">{r.callerName}</Txt>
          <Txt v="small" color="muted" num translate="no">{`${digitGroups(r.phone)}, ${r.code}`}</Txt>
        </View>
        <Txt v="heading" num>{exact(r.total)}</Txt>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Badge text={stage.label} tone={stage.tone} />
        {canSend(r) && <Badge icon="time-outline" tone={urgent ? 'danger' : 'neutral'} text={left > 0 ? `${countdown(left)} left` : 'Time is up'} />}
        {isTestOrder(r) && <Badge text="Test order" tone="warning" />}
      </View>
      <Txt v="small" numberOfLines={2} translate="no">{r.itemsSummary}</Txt>
      {r.problem ? <Txt v="small" color="warning">{r.problem}</Txt> : null}
      {urgent && <Button icon="call" title={`Call ${r.callerName}. The link ends soon`} onPress={() => call(r.phone)} />}
    </Card>
  );
}

export function PhoneOrdersScreen() {
  const { c } = useTheme();
  const router = useRouter();
  const { me } = useSession();
  const taking = useTaking();
  const { place, root } = taking;
  const [view, setView] = useState<'waiting' | 'today'>('waiting');
  const load = usePhoneOrders(place?.id);
  const rows = load.data?.rows;
  usePaidNews(rows);
  const waiting = (rows ?? []).filter(isWaiting);

  // One touch signal for each order whose time is nearly up.
  const now = useNow(5000);
  const rung = useRef(new Set<string>());
  const due = waiting.filter((r) => shouldCall(r, now)).map((r) => `${r.id}:${r.expiresAt}`).join();
  useEffect(() => {
    const fresh = due.split(',').filter((k) => k && !rung.current.has(k));
    fresh.forEach((k) => rung.current.add(k));
    if (fresh.length) haptic.warn();
  }, [due]);

  if (!place) return <NoPlace taking={taking} title="Phone orders" />;
  const draft = keptFor(me?.id, place.id)?.draft;
  const go = (path: string, params: Record<string, string> = {}) => router.push({ pathname: `${root}/${path}`, params: { ...params, r: place.id } } as never);
  return (
    <Screen back title="Phone orders" sub={taking.assistant ? place.name : undefined} load={load} scroll={false}
      top={<Chips value={view} onChange={setView} items={[{ id: 'waiting', label: 'Waiting for payment', count: rows && waiting.length }, { id: 'today', label: 'Today', count: rows?.length }]} />}
      footer={<Button icon="call" title={draft && isStarted(draft) ? (draft.edit ? `Go on changing ${draft.edit.code}` : 'Go on with the order') : 'New phone order'} onPress={() => go('new')} />}>
      <FlashList data={view === 'waiting' ? waiting : rows ?? []} keyExtractor={(r) => r.id} contentContainerStyle={{ padding: space.lg }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListEmptyComponent={view === 'waiting'
          ? <Empty title="Nobody has to pay" body="Phone orders wait here until the customer has paid." />
          : <Empty icon="call-outline" title="No phone orders today" body="When a customer calls, press New phone order and start with their number." />}
        renderItem={({ item }) => <OrderRow row={item} onPress={() => go('[id]', { id: item.id })} />} />
    </Screen>
  );
}

export function NewPhoneOrderScreen() {
  const taking = useTaking();
  if (!taking.place?.branches.length) return <NoPlace taking={taking} title="New phone order" />;
  return <NewOrder key={taking.place.id} place={taking.place} assistant={taking.assistant} root={taking.root} />;
}

/** One phone order: send the link, and follow the payment. */
export function PhoneOrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const taking = useTaking();
  const { place, root } = taking;
  const router = useRouter();
  const { me } = useSession();
  const { ask, toast } = useFeedback();
  const [busy, setBusy] = useState<string | null>(null);
  const list = usePhoneOrders(place?.id);
  const listed = list.data?.rows.find((r) => r.id === id);
  // Closed on an earlier day: only its own route still has it.
  const old = useLoad<Detail>(place && list.data && !listed ? phonePath(place.id, `/${id}`) : null);
  const row = listed ?? old.data?.phoneOrder;
  usePaidNews(list.data?.rows);
  if (!place) return <NoPlace taking={taking} title="Phone order" />;

  async function act(path: 'extend' | 'cancel') {
    if (!row || busy) return;
    if (path === 'cancel' && (await ask({ title: `Cancel ${row.code}?`, body: 'The payment link stops working.', yes: 'Cancel the order', no: 'Keep it', danger: true })) === null) return;
    setBusy(path);
    try {
      const r = await phoneSend<{ phoneOrder: PhoneRow }>(place!.id, `/${row.id}/${path}`, {});
      toast(path === 'cancel' ? `${row.code} is cancelled.` : `The link for ${row.code} works until ${clock(r.phoneOrder.expiresAt)}.`);
    } catch (e) { toast(said(e), 'danger'); }
    await list.reload();
    setBusy(null);
  }
  async function edit() {
    if (!row || !me || busy) return;
    const now = keptFor(me.id, place!.id)?.draft;
    if (now && isStarted(now) && now.edit?.id !== row.id && (await ask({ title: 'Drop the order you have not saved?', body: 'You have an order that is not saved yet. It is lost when you change this one.', yes: 'Drop it and change this one', danger: true })) === null) return;
    setBusy('edit');
    try {
      const next = draftFromDetail(await api<Detail>(phonePath(place!.id, `/${row.id}`)));
      keepDraft(me.id, place!.id, next.draft, next.missing);
      router.push({ pathname: `${root}/new`, params: { r: place!.id } } as never);
    } catch (e) { toast(said(e), 'danger'); }
    setBusy(null);
  }

  const head = row && headline(row);
  const load = row || !list.data ? list : old;
  return (
    <Screen back title={row?.code ?? 'Phone order'} sub={taking.assistant ? place.name : undefined} load={{ ...load, data: row ?? undefined, loading: !row && !load.error }}
      footer={row && !isWaiting(row) ? <Button icon="call" title="New phone order" onPress={() => router.replace({ pathname: `${root}/new`, params: { r: place.id } } as never)} /> : undefined}>
      {row && head ? (
        <>
          <Card tone={row.stage === 'PAID' ? 'success' : undefined}>
            <Badge text={STAGE[row.stage].label} tone={STAGE[row.stage].tone} />
            <Txt v="title" accessibilityLiveRegion="polite">{head.title}</Txt>
            <Txt>{head.body}</Txt>
            {row.problem && head.body !== row.problem ? <Note>{row.problem}</Note> : null}
          </Card>
          {canSend(row) && <SendPanel key={row.id} row={row} restaurantId={place.id} onChanged={list.reload} />}
          <Card>
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <View style={{ flex: 1 }}>
                <Txt v="heading" translate="no">{row.callerName}</Txt>
                <Txt num selectable translate="no">{digitGroups(row.phone)}</Txt>
              </View>
              <Txt v="title" num>{exact(row.total)}</Txt>
            </View>
            <Txt v="small" color="muted">{TYPE_LABEL[row.fulfillmentType] ?? row.fulfillmentType}</Txt>
            <Txt translate="no">{row.itemsSummary}</Txt>
            {row.scheduledFor ? <Txt>{`For ${whenText(row.scheduledFor)}`}</Txt> : null}
            <Txt v="small" color="muted">{row.takenBy.role === 'ADMIN_ASSIST' ? `Taken by ${row.takenBy.name}, admin assistant` : `Taken by ${row.takenBy.name}`}</Txt>
            {row.stage !== 'PAID' && <Button kind="soft" icon="call" title="Call the customer" onPress={() => call(row.phone)} />}
            {(row.stage === 'PAID' || row.refund) && (
              <>
                <Txt v="strong">{statusLabel(row.orderStatus, row.fulfillmentType)}</Txt>
                <Button kind="soft" icon="receipt-outline" title="Open the order" onPress={() => router.push({ pathname: taking.assistant ? '/p/orders/[id]' : '/r/orders/[id]', params: { id: row.orderId } } as never)} />
              </>
            )}
          </Card>
          {(isWaiting(row) || row.canEdit) && row.stage !== 'PAYING' && <Button kind="outline" icon="time-outline" title="Give more time" busy={busy === 'extend'} disabled={!!busy} onPress={() => void act('extend')} />}
          {row.canEdit && <Button kind="outline" icon="create-outline" title="Change the order" busy={busy === 'edit'} disabled={!!busy} onPress={() => void edit()} />}
          {row.canCancel && <Button kind="plain" icon="close" title="Cancel the order" busy={busy === 'cancel'} disabled={!!busy} onPress={() => void act('cancel')} />}
        </>
      ) : <Skeleton />}
    </Screen>
  );
}
