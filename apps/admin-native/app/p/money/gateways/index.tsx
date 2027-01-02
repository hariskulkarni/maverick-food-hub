/** Live or test for the whole platform, and the way to the keys of each restaurant. */
import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { MoneyList, useAct } from '@/components/platform-money';
import { Badge, Button, Card, Empty, Field, Screen, SearchField, Txt } from '@/components/ui';
import { modeSwitch, type PaymentMode } from '@/lib/money-rules';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Choice { id: string; name: string; slug: string; status: string; parentId: string | null; depth: number }

export default function Gateways() {
  const router = useRouter();
  const list = useLoad<{ restaurants: Choice[] }>('/api/platform/restaurants/picker');
  const mode = useLoad<PaymentMode>('/api/platform/payment-mode');
  const site = useLoad<{ demo: boolean }>('/api/app/admin/money/restaurants');
  const reload = async () => { await Promise.all([list.reload(), mode.reload()]); };
  const { act, busy, notice } = useAct(reload);
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const m = mode.data;
  const sw = m && modeSwitch(m);
  const sum = (k: 'openLive' | 'openTest') => m?.restaurants.reduce((n, r) => n + r[k], 0) ?? 0;
  const all = list.data?.restaurants ?? [];
  const rows = all.filter((r) => `${r.name} ${r.slug}`.toLowerCase().includes(q.trim().toLowerCase()));

  const change = async () => {
    if (!sw) return;
    const r = await act({
      id: 'mode', path: '/api/platform/payment-mode', method: 'PUT', json: { mode: sw.next }, done: sw.next === 'live' ? 'Live mode is on.' : 'Test mode is on.',
      ask: { title: `${sw.title}?`, body: `${sw.warning} It applies to every restaurant at once.`, yes: sw.title, danger: true },
    });
    if (r) { setAsking(false); setTyped(''); }
  };

  const header = (
    <>
      {notice}
      {mode.error && <Card tone="danger"><Txt>{mode.error.message}</Txt><Button small kind="outline" title="Try again" onPress={() => void mode.reload()} /></Card>}
      {m && sw && (
        <Card>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' }}>
            <Txt v="heading" accessibilityRole="header">Payment mode</Txt>
            <Badge text={m.mode === 'test' ? 'Test' : 'Live'} tone={m.mode === 'test' ? 'warning' : 'success'} />
          </View>
          <Txt>Live: customers order for real. Online payments use the live keys of each restaurant.</Txt>
          <Txt>Test: every new order on the whole platform is a test order. It is paid with Razorpay test keys, no real money moves, and it stays out of reports, payouts and rewards.</Txt>
          <Txt>An order keeps the mode it was placed in, so open orders and their refunds are not changed by the switch.</Txt>
          <Txt color="muted">{`Open orders: ${sum('openLive')} live, ${sum('openTest')} test`}</Txt>
          {!asking ? <Button kind={m.mode === 'test' ? 'primary' : 'outline'} title={sw.title} onPress={() => setAsking(true)} /> : (
            <Card tone="warning">
              <Txt v="strong">{sw.warning}</Txt>
              {sw.notReady.length > 0 && <Txt>{sw.notReadyText}</Txt>}
              {sw.notReady.map((r) => <Txt key={r.id} translate="no">{`• ${r.name}`}</Txt>)}
              {site.data?.demo && <Txt>This is the demo site. It takes no real money in either mode.</Txt>}
              <Field label={sw.word === 'TEST' ? 'Type TEST to confirm' : 'Type LIVE to confirm'} value={typed} onChangeText={setTyped} autoCapitalize="characters" autoCorrect={false} autoComplete="off" />
              <Button kind="danger" title={sw.title} busy={busy === 'mode'} disabled={!!busy || typed.trim().toUpperCase() !== sw.word} onPress={() => void change()} />
              <Button kind="outline" title="Cancel" disabled={!!busy} onPress={() => { setAsking(false); setTyped(''); }} />
            </Card>
          )}
        </Card>
      )}
      <Txt v="heading" accessibilityRole="header">Restaurants and their keys</Txt>
      <SearchField value={q} onChangeText={setQ} placeholder="Name or web address" />
    </>
  );
  return (
    <Screen title="Payment gateways" back load={list} scroll={false}>
      <MoneyList rows={rows} load={{ refreshing: list.refreshing, refresh: async () => { await Promise.all([list.refresh(), mode.reload()]); } }} header={header} empty={<Empty icon="storefront-outline" title="No restaurants match" />}>
        {(r) => {
          const keys = m?.restaurants.find((x) => x.id === r.id);
          const parent = all.find((x) => x.id === r.parentId);
          return (
            <Card onPress={() => router.push(`/p/money/gateways/${r.id}`)} label={r.name}>
              <Txt v="strong" translate="no">{r.name}</Txt>
              {parent && <Txt v="small" color="muted">{`Outlet of ${parent.name}`}</Txt>}
              {keys && (
                <>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    <Badge text={keys.liveReady ? 'Live keys ready' : 'No live keys'} tone={keys.liveReady ? 'success' : 'warning'} icon={keys.liveReady ? 'checkmark' : 'alert'} />
                    <Badge text={keys.testReady ? 'Test keys ready' : 'No test keys'} tone={keys.testReady ? 'success' : 'neutral'} icon={keys.testReady ? 'checkmark' : 'alert'} />
                  </View>
                  <Txt v="small" color="muted">{`Open orders: ${keys.openLive} live, ${keys.openTest} test`}</Txt>
                </>
              )}
            </Card>
          );
        }}
      </MoneyList>
    </Screen>
  );
}
