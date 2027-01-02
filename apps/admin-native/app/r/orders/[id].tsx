import { useCallback, useEffect } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Button, IconButton, Screen } from '@/components/ui';
import { OrderDetailBody } from '@/components/orders';
import { useOrderActions } from '@/components/orders/actions';
import { usePrint } from '@/components/orders/print';
import { useLive } from '@/components/orders/use-live';
import { canCancel, canChooseRider, canRemoveGift, type Order } from '@/lib/orders';
import { alertHandled } from '@/lib/alerts';
import { useLoad } from '@/lib/use-load';

export default function OrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad<Order>(`/api/app/admin/orders/${id}`, { everyMs: 15_000, on: 'orders' });
  const { data: o, mutate, reload } = load;
  useLive(`order:${id}`, reload);
  const patch = useCallback((_id: string, change: Partial<Order>) => mutate((d) => ({ ...d, ...change })), [mutate]);
  // Whoever opens the order has heard the alert.
  useEffect(() => { void alertHandled(id); }, [id]);
  const act = useOrderActions({ patch, reload });
  const print = usePrint();
  const busy = !!act.busy[id];

  return (
    <Screen back title={o?.code ?? 'Order'} load={load} footer={o && act.buttons(o)}
      right={o && print.can(o) ? <IconButton icon="print-outline" label="Print or share" onPress={() => print.open(o)} /> : undefined}>
      {o && (
        <>
          <OrderDetailBody order={o} riderAction={canChooseRider(o) ? <Button kind="soft" icon="bicycle" title="Choose a rider" disabled={busy} onPress={() => act.chooseRider(o)} /> : undefined} />
          {canRemoveGift(o) && <Button kind="outline" icon="gift-outline" title="Remove gift" disabled={busy} onPress={() => void act.removeGift(o)} />}
          {canCancel(o) && <Button kind="outline" icon="close" title="Cancel order" disabled={busy} onPress={() => act.cancel(o)} />}
        </>
      )}
      {act.sheets}
      {print.sheet}
    </Screen>
  );
}
