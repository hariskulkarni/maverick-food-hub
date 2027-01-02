/** The calm lower half of the restaurant's home: setup, best sellers, peak hours, payments and menu changes. */
import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Card, Empty, Row, Skeleton, Txt, useFeedback } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { ago, money } from '@/lib/format';
import { space, useTheme } from '@/lib/theme';
import type { useLoad } from '@/lib/use-load';
import { PeakHours } from './sales-chart';

interface Setup {
  complete: boolean; percent: number;
  failing: { key: string; label: string; detail: string; step: string }[];
  remaining: { key: string; title: string; summary: string; skipped: boolean }[];
}
export interface MoreData {
  sellers: { name: string; qty: number }[];
  peak: { hour: number; count: number }[];
  mix: { method: string; count: number; revenue: number }[];
  changes: { id: string; text: string; at: string }[];
  setup: Setup | null;
}
const METHOD: Record<string, string> = { COD: 'Cash', WALLET: 'Wallet and rewards', RAZORPAY: 'Razorpay', PHONEPE: 'PhonePe' };

const Heading = ({ children }: { children: string }) => <Txt v="heading" accessibilityRole="header">{children}</Txt>;

function Share({ part }: { part: number }) {
  const { c } = useTheme();
  return (
    <View style={{ height: 6, borderRadius: 3, backgroundColor: c.primarySoft, overflow: 'hidden' }}>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: c.primary, width: `${Math.round(part * 100)}%` }} />
    </View>
  );
}

export function SetupCard({ setup: s, onHidden }: { setup: Setup; onHidden: () => Promise<void> }) {
  const router = useRouter();
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const n = s.failing.length;
  const items = `${n} required item${n === 1 ? '' : 's'}`;
  // The other steps have no screen in the app yet.
  const open = (step: string) => (step === 'menu' ? () => router.push('/r/menu') : undefined);
  const hide = async () => {
    setBusy(true);
    try {
      await api('/api/admin/onboarding/dismiss', { method: 'POST' });
      await onHidden();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Flavrly could not do this. Try again.', 'danger');
    }
    setBusy(false);
  };
  return (
    <Card>
      <Heading>{s.complete ? 'Setup complete' : 'Get your restaurant live'}</Heading>
      <Txt color="muted">{s.complete
        ? n ? `${items} changed since you went live` : 'Everything customers need is in place.'
        : `${s.percent}% done · ${n ? `${items} left` : 'all required checks pass — you can go live'}`}</Txt>
      {!s.complete && <Share part={s.percent / 100} />}
      {s.failing.map((f) => <Row key={f.key} icon="alert-circle" tone="danger" title={f.label} sub={f.detail} onPress={open(f.step)} />)}
      {s.remaining.map((r) => <Row key={r.key} icon={r.skipped ? 'remove-circle-outline' : 'ellipse-outline'} title={r.title} sub={r.summary} right={r.skipped ? <Txt v="small" color="muted">Skipped</Txt> : undefined} onPress={open(r.key)} />)}
      {s.complete && <Button kind="plain" title="Hide" busy={busy} onPress={() => void hide()} />}
    </Card>
  );
}

export function HomeMore({ load }: { load: ReturnType<typeof useLoad<MoreData>> }) {
  const d = load.data;
  if (!d) {
    return load.error
      ? <Empty icon="alert-circle-outline" title="The rest of the page did not load" body={load.error.message} action={<Button kind="outline" icon="refresh" title="Try again" busy={load.refreshing} onPress={() => void load.refresh()} />} />
      : <Skeleton count={2} />;
  }
  const total = d.mix.reduce((sum, m) => sum + m.revenue, 0);
  return (
    <>
      {d.setup && <SetupCard setup={d.setup} onHidden={load.reload} />}
      <Card>
        <Heading>Payment mix (today)</Heading>
        {d.mix.length === 0 && <Txt color="muted">No orders yet.</Txt>}
        {d.mix.map((m) => (
          <View key={m.method} style={{ gap: space.xs }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <View style={{ flex: 1 }}><Txt v="strong">{METHOD[m.method] ?? m.method}</Txt><Txt v="small" color="muted">{`${m.count} orders`}</Txt></View>
              <Txt v="strong" num>{money(m.revenue)}</Txt>
            </View>
            <Share part={total ? m.revenue / total : 0} />
          </View>
        ))}
      </Card>
      <Card>
        <Heading>Best sellers (30 days)</Heading>
        {d.sellers.length === 0 && <Txt color="muted">No orders yet.</Txt>}
        {d.sellers.map((s) => (
          <View key={s.name} style={{ gap: space.xs }}>
            <View style={{ flexDirection: 'row', gap: space.md }}>
              <Txt translate="no" style={{ flex: 1 }}>{s.name}</Txt>
              <Txt v="strong" num>{`${s.qty} sold`}</Txt>
            </View>
            <Share part={s.qty / (d.sellers[0]!.qty || 1)} />
          </View>
        ))}
      </Card>
      <Card>
        <Heading>Peak hours (14 days)</Heading>
        <PeakHours data={d.peak} />
      </Card>
      <Card>
        <Heading>Recent menu changes</Heading>
        {d.changes.length === 0 && <Txt color="muted">No recent menu or integration changes.</Txt>}
        {d.changes.map((x) => <View key={x.id}><Txt>{x.text}</Txt><Txt v="small" color="muted">{ago(x.at)}</Txt></View>)}
      </Card>
    </>
  );
}
