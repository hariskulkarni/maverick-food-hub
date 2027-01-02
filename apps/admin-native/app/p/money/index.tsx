/** Money of the platform: what waits for a decision, and the way to each part. */
import { View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { Badge, Card, Row, Screen, StatTile, Txt } from '@/components/ui';
import { rupees, type RzpAttention } from '@/lib/money-rules';
import { useSession } from '@/lib/session';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Overview {
  payouts: { requested: number; requestedCount: number; paid: number; failed: number; late: number; trips: number };
  cod: { pending: number; collectedToday: number; mismatches: number };
  mode: 'live' | 'test'; razorpay: RzpAttention | null; youpi: { requests: number; exceptions: number } | null;
}

export default function Money() {
  const router = useRouter();
  const { me } = useSession();
  const load = useLoad<Overview>('/api/app/admin/money', { everyMs: 30_000, on: ['money', 'orders'] });
  const d = load.data;
  const go = (to: string) => () => router.push(to as Href);
  const superAdmin = me?.role === 'SUPER_ADMIN';
  const attention = d?.razorpay ? d.razorpay.openDisputes + d.razorpay.failedRefunds + d.razorpay.extraCaptures + d.razorpay.amountMismatches + d.razorpay.paidCashToo + d.razorpay.deadLetteredEvents : 0;
  const count = (n: number) => (n > 0 ? <Badge text={String(n)} tone="warning" /> : undefined);

  return (
    <Screen title="Money" back load={load}>
      {d && (
        <>
          {d.mode === 'test' && <Card tone="warning"><Txt v="strong">Test mode is on</Txt><Txt>Every new order is a test order. No real money moves.</Txt></Card>}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
            <StatTile icon="wallet" tone="warning" label="Riders want to withdraw" value={rupees(d.payouts.requested)} sub={`${d.payouts.requestedCount} requests`} onPress={go('/p/money/rider-payouts')} />
            <StatTile icon="alarm" tone={d.payouts.late ? 'danger' : 'success'} label="Late withdrawals" value={String(d.payouts.late)} sub="Older than 3 working days" onPress={go('/p/money/rider-payouts?show=LATE')} />
            <StatTile icon="cash" tone="warning" label="Cash still with riders" value={rupees(d.cod.pending)} sub="Not handed over yet" onPress={go('/p/money/cod?status=PENDING_COLLECTION')} />
            <StatTile icon="alert-circle" tone={d.cod.mismatches ? 'danger' : 'success'} label="Cash that does not match" value={String(d.cod.mismatches)} onPress={go('/p/money/cod?status=MISMATCH')} />
          </View>
          <Card>
            <Row icon="wallet" title="Rider withdrawals" sub="Pay riders and decide on failed trips" right={count(d.payouts.requestedCount + d.payouts.trips)} onPress={go('/p/money/rider-payouts')} />
            <Row icon="cash" title="Cash on delivery" sub="Cash that riders collected" right={count(d.cod.mismatches)} onPress={go('/p/money/cod')} />
            {superAdmin && <Row icon="document-text" title="Settlements" sub="What each restaurant is owed" onPress={go('/p/money/settlements')} />}
            <Row icon="calculator" title="Rider pay rules" sub="What a rider earns for a trip" onPress={go('/p/money/rules')} />
          </Card>
          {superAdmin && (
            <Card>
              <Row icon="card" title="Payment gateways" sub="Keys of each restaurant, live and test mode" right={<Badge text={d.mode === 'test' ? 'Test' : 'Live'} tone={d.mode === 'test' ? 'warning' : 'success'} />} onPress={go('/p/money/gateways')} />
              <Row icon="list" title="Razorpay" sub="Payments, refunds, disputes and settlements" right={count(attention)} onPress={go('/p/money/razorpay')} />
              <Row icon="qr-code" title="Flavrly PG" sub="Connection and requests of restaurants" right={count(d.youpi?.requests ?? 0)} onPress={go('/p/money/youpi')} />
              <Row icon="business" title="Receiving accounts" sub="Bank accounts for Flavrly PG" onPress={go('/p/money/youpi/accounts')} />
              <Row icon="construct" title="Flavrly PG operations" sub="Exceptions and approvals" right={count(d.youpi?.exceptions ?? 0)} onPress={go('/p/money/youpi/ops')} />
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}
