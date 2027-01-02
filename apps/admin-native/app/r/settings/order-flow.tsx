import { useRouter } from 'expo-router';
import { Button, Card, Field, Row, Screen, Toggle, Txt } from '@/components/ui';
import { useEdit, useSave } from '@/components/settings/form';
import { api } from '@/lib/api';
import { typedAmount, typedWhole } from '@/lib/menu-rules';
import { numberProblem } from '@/lib/settings-rules';
import { useSettings } from '@/lib/settings';
import { space } from '@/lib/theme';

export default function OrderFlow() {
  const load = useSettings();
  const router = useRouter();
  const f = load.data?.orderFlow;
  const { v, changed, dirty, set } = useEdit(f && { ...f, reservationDeposit: String(f.reservationDeposit), reservationDiscountPct: String(f.reservationDiscountPct), reservationDurationMin: String(f.reservationDurationMin) });
  const { busy, save } = useSave(dirty);
  const wrong = v ? { deposit: numberProblem(v.reservationDeposit, 0, 100_000), pct: numberProblem(v.reservationDiscountPct, 0, 100, true), min: numberProblem(v.reservationDurationMin, 15, 600, true) } : null;
  const numbers = ['reservationDeposit', 'reservationDiscountPct', 'reservationDurationMin'];
  const go = () => save(() => api('/api/admin/settings/order-flow', { method: 'PATCH', json: Object.fromEntries(Object.entries(changed).filter(([k]) => v!.dineInEnabled || !numbers.includes(k)).map(([k, x]) => [k, numbers.includes(k) ? Number(x) : x])) }), 'Order settings saved');

  return (
    <Screen title="How orders work" back load={load} footer={<Button title="Save" busy={busy} disabled={!dirty || (!!v?.dineInEnabled && !!(wrong?.deposit || wrong?.pct || wrong?.min))} onPress={() => void go()} />}>
      {v && wrong && (
        <>
          <Card>
            <Toggle title="Accept orders by itself" sub="A new order goes to the kitchen without anyone pressing Accept." value={v.autoAcceptOrders} onChange={(autoAcceptOrders) => set({ autoAcceptOrders })} />
            <Toggle title="Orders for later" sub="Customers can choose a later time for their order." value={v.scheduledOrdersEnabled} onChange={(scheduledOrdersEnabled) => set({ scheduledOrdersEnabled })} />
            <Toggle title="Pickup" sub="Customers can collect the order themselves. Pickup orders are always paid online, so this needs online payments." value={v.selfPickupEnabled} onChange={(selfPickupEnabled) => set({ selfPickupEnabled })} />
          </Card>
          <Card style={{ gap: space.md }}>
            <Toggle title="Table booking" sub="Customers can book a table and eat at the restaurant." value={v.dineInEnabled} onChange={(dineInEnabled) => set({ dineInEnabled })} />
            {v.dineInEnabled && (
              <>
                <Field label="Deposit for a booking (₹)" value={v.reservationDeposit} keyboardType="decimal-pad" maxLength={9} error={wrong.deposit} onChangeText={(t) => set({ reservationDeposit: typedAmount(t) })} />
                <Field label="Discount for booked tables (%)" value={v.reservationDiscountPct} keyboardType="number-pad" maxLength={3} error={wrong.pct} onChangeText={(t) => set({ reservationDiscountPct: typedWhole(t) })} />
                <Field label="How long a table is kept (minutes)" value={v.reservationDurationMin} keyboardType="number-pad" maxLength={3} error={wrong.min} onChangeText={(t) => set({ reservationDurationMin: typedWhole(t) })} />
              </>
            )}
          </Card>
          <Card>
            <Toggle title="Free gifts" sub="Add a free dish to an order when your rules say so." value={v.allowFreebies} onChange={(allowFreebies) => set({ allowFreebies })} />
            <Row icon="gift-outline" title="Rules for free gifts" onPress={() => router.push('/r/offers/freebies' as never)} />
          </Card>
          <Txt v="small" color="muted">How long an order takes to cook and how riders are called is under How orders find a rider.</Txt>
        </>
      )}
    </Screen>
  );
}
