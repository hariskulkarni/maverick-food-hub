import { useState } from 'react';
import { OrderCard } from './card';
import { Button, Empty, Field, Note, Sheet, Skeleton, Tick, Txt } from '@/components/ui';
import { useBoard } from '@/lib/board';
import { REFUSE_REASONS, STANDARD, STATUS, type Order, type ScreenSettings } from '@/lib/orders';
import { useLoad } from '@/lib/use-load';

const OTHER = 'Another reason';

/** Why the kitchen cannot make it. The order may change under the open sheet: then it says so and sends nothing. */
export function RefuseSheet({ order, onClose }: { order: Order; onClose: () => void }) {
  const { data, refuse, busy } = useBoard();
  const [reason, setReason] = useState<string | null>(null);
  const [text, setText] = useState('');
  const now = data?.orders.find((o) => o.id === order.id);
  const open = now?.status === 'RECEIVED';
  const sending = busy.has(order.id);
  const note = reason === OTHER ? text.trim() : reason;
  const send = async () => { if (note && (await refuse(order, note))) onClose(); };
  return (
    <Sheet open onClose={onClose} title={`Refuse order ${order.code}`} busy={sending}>
      {!open && !sending ? (
        <Note tone="info">{now ? `This order was changed on another screen. It is now: ${STATUS[now.status] ?? now.status}` : 'This order is no longer waiting. Somebody else has answered it, or it was cancelled.'}</Note>
      ) : (
        <>
          <Txt color="muted">The customer’s order is cancelled. If the customer has paid, they are refunded.</Txt>
          {[...REFUSE_REASONS, OTHER].map((r) => <Tick key={r} radio title={r} on={reason === r} onPress={() => setReason(r)} />)}
          {reason === OTHER && <Field label="Reason" value={text} onChangeText={setText} maxLength={200} autoFocus />}
          <Button main kind="danger" icon="close" title="Refuse the order" disabled={!note} busy={sending} onPress={() => void send()} />
        </>
      )}
      <Button kind="outline" title={open ? 'Keep the order' : 'Close'} disabled={sending} onPress={onClose} />
    </Sheet>
  );
}

/** The last orders that left the board: to read again, or to print. */
export function RecallSheet({ onClose, screenOf }: { onClose: () => void; screenOf: (o: Order) => ScreenSettings }) {
  const load = useLoad<{ orders: Order[] }>('/api/app/kitchen/recent');
  const [now] = useState(() => Date.now());
  return (
    <Sheet open onClose={onClose} title="Last finished orders">
      {load.loading && <Skeleton />}
      {load.error && <Note tone="danger">{load.error.message}</Note>}
      {load.data?.orders.length === 0 && <Empty icon="receipt-outline" title="Nothing yet" body="Orders that leave the board stay here for 12 hours." />}
      {load.data?.orders.map((o) => <OrderCard key={o.id} past order={o} now={now} screen={screenOf(o) ?? STANDARD} />)}
      <Button kind="outline" title="Close" onPress={onClose} />
    </Sheet>
  );
}
