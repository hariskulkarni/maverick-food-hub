import { useState } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Note } from '@/components/menu/parts';
import { CopyRow } from '@/components/money/parts';
import { Badge, Card, Chips, Screen, Txt } from '@/components/ui';
import { dayClock } from '@/lib/format';
import { exact } from '@/lib/orders';
import { useOwn } from '@/lib/settings';
import { space, useTheme, type Tone } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

const API = '/api/admin/integrations/novaryq';
interface Overview {
  flagEnabled: boolean; status: string; lastTestedAt: string | null; lastError: string | null; health: keyof typeof HEALTH; lastWebhook: { at: string; event: string } | null;
  branches: { id: string; name: string; location: { novaryqLocationId: string } | null }[]; counts: Record<string, number>; restaurantUrl: string | null; menuMaster: boolean; linkedItems: number;
}
interface Log {
  syncs: { id: string; state: string; attempts: number; lastError: string | null; novaryqOrderNumber: string | null; updatedAt: string; order: { code: string; total: number } | null }[];
  events: { id: string; event: string; receivedAt: string; processedAt: string | null; error: string | null }[];
}
const HEALTH = {
  healthy: { text: 'Working', tone: 'success' }, degraded: { text: 'Needs attention', tone: 'warning' }, failing: { text: 'Failing', tone: 'danger' }, off: { text: 'Off', tone: 'neutral' }, not_connected: { text: 'Not connected', tone: 'neutral' },
} as const;
const STATE: Record<string, { text: string; tone: Tone }> = { SENT: { text: 'Sent', tone: 'success' }, PENDING: { text: 'Waiting', tone: 'warning' }, FAILED: { text: 'Failed', tone: 'danger' }, DEAD: { text: 'Gave up', tone: 'danger' },
  CANCEL_PENDING: { text: 'Cancelling', tone: 'warning' }, CANCELLED: { text: 'Cancelled', tone: 'neutral' }, COMPLETE_PENDING: { text: 'Completing', tone: 'warning' }, COMPLETED: { text: 'Completed', tone: 'success' } };
const FILTERS = [{ id: 'ALL', label: 'All' }, { id: 'FAILED', label: 'Failed' }, { id: 'DEAD', label: 'Gave up' }, { id: 'PENDING', label: 'Waiting' }, { id: 'SENT', label: 'Sent' }] as const;

/** The POS connection as it stands. Looking only: the switch for all of Flavrly is off, and the website refuses changes until then. */
export default function PosConnection() {
  const load = useOwn<Overview>(API);
  const { c } = useTheme();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('ALL');
  const log = useLoad<Log>(load.data ? `${API}/syncs${filter === 'ALL' ? '' : `?state=${filter}`}` : null, { everyMs: 30_000 });
  const o = load.data;
  const steps = o ? [
    { done: o.status === 'CONNECTED', text: 'Novaryq account connected' }, { done: o.branches.some((b) => b.location), text: 'Branches linked' }, { done: o.linkedItems > 0, text: `${o.linkedItems} dishes linked` },
    { done: !!o.lastWebhook, text: 'Updates from Novaryq arrive' }, { done: o.menuMaster, text: 'Novaryq keeps the menu' },
  ] : [];
  return (
    <Screen title="POS connection" sub="Novaryq" back load={load}>
      {o && (
        <>
          {!o.flagEnabled && <Note tone="info">The Novaryq connection is not switched on for Flavrly yet. You can look around, but nothing can be changed.</Note>}
          <Card>
            <Badge text={HEALTH[o.health].text} tone={HEALTH[o.health].tone} />
            <Txt v="small" color="muted">{`${o.counts.SENT ?? 0} sent, ${o.counts.PENDING ?? 0} waiting, ${o.counts.FAILED ?? 0} failed, ${o.counts.DEAD ?? 0} gave up`}</Txt>
            <Txt v="small" color="muted">{o.lastTestedAt ? `Last test: ${dayClock(o.lastTestedAt)}` : 'Not tested yet.'}</Txt>
            {o.lastError ? <Txt v="small" color="danger">{o.lastError}</Txt> : null}
            {steps.map((s, i) => (
              <View key={i} accessible accessibilityLabel={`${s.text}, ${s.done ? 'Done' : 'Not yet'}`} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
                <Ionicons name={s.done ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={s.done ? c.success : c.muted} /><Txt style={{ flex: 1 }}>{s.text}</Txt>
              </View>
            ))}
          </Card>
          <Card>
            <Txt v="heading">Branches</Txt>
            {o.branches.map((b) => <View key={b.id}><Txt v="strong" translate="no">{b.name}</Txt><Txt v="small" color="muted">{b.location ? `Linked to ${b.location.novaryqLocationId}` : 'Not linked'}</Txt></View>)}
          </Card>
          {o.restaurantUrl && <Card><CopyRow label="Your Flavrly page" value={o.restaurantUrl} /></Card>}
          <Card>
            <Txt v="heading">Updates from Novaryq</Txt>
            <Txt v="small" color="muted">{o.lastWebhook ? `Last one: ${dayClock(o.lastWebhook.at)}, ${o.lastWebhook.event}` : 'None has arrived yet.'}</Txt>
            {log.data?.events.map((e) => <View key={e.id}><Txt v="small" translate="no">{e.event}</Txt><Txt v="small" color={e.error ? 'danger' : 'muted'}>{e.error ?? (e.processedAt ? `Done, ${dayClock(e.processedAt)}` : `Arrived, ${dayClock(e.receivedAt)}`)}</Txt></View>)}
          </Card>
          <Txt v="heading">Orders sent to the POS</Txt>
          <View style={{ marginHorizontal: -space.lg }}><Chips items={[...FILTERS]} value={filter} onChange={setFilter} /></View>
          {log.error && <Txt color="danger">{log.error.message}</Txt>}
          {log.data && !log.data.syncs.length && <Txt color="muted">No orders here.</Txt>}
          {log.data?.syncs.map((s) => (
            <Card key={s.id}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }}><Txt v="strong" translate="no">{s.order?.code ?? '-'}</Txt>{s.order && <Txt num>{exact(s.order.total)}</Txt>}</View>
              <Badge text={STATE[s.state]?.text ?? s.state} tone={STATE[s.state]?.tone ?? 'neutral'} />
              {s.novaryqOrderNumber ? <Txt v="small" translate="no">{s.novaryqOrderNumber}</Txt> : null}
              <Txt v="small" color="muted">{`${s.attempts} tries, ${dayClock(s.updatedAt)}`}</Txt>
              {s.lastError ? <Txt v="small" color="danger">{s.lastError}</Txt> : null}
            </Card>
          ))}
        </>
      )}
    </Screen>
  );
}
