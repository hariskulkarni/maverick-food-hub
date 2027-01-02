/** An SOS of a rider: who, where, since when, and what staff may do about it. */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Badge, Button, Card, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { ago, dayClock } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import type { Scope, Sos } from '@/lib/map-data';
import { useSession } from '@/lib/session';
import { space } from '@/lib/theme';
import { changed } from '@/lib/use-load';
import { CallButton, saidBy } from './parts';

const who = (a: Sos) => a.rider.name ?? a.rider.phone ?? 'Rider';

export function SosCard({ alert: a, scope, onDone, onMap }: { alert: Sos; scope: Scope; onDone: () => void; onMap?: () => void }) {
  const { me } = useSession();
  const { ask, toast } = useFeedback();
  const [busy, setBusy] = useState('');
  const open = a.status === 'ACTIVE';
  const may = scope === 'p' && !!me?.can.includes('riders:write');
  const seen = !!a.delivery?.acknowledgedAt;

  const run = async (name: string, go: () => Promise<unknown>, done: string) => {
    setBusy(name);
    try { await go(); toast(done); } catch (e) { toast(saidBy(e), 'danger'); }
    setBusy('');
    changed('riders');
    onDone();
  };
  const close = async (status: 'RESOLVED' | 'CANCELLED') => {
    const yes = status === 'RESOLVED';
    const resolvedNote = await ask({
      title: yes ? 'Mark this alert resolved?' : 'Cancel this alert?', body: 'This cannot be undone.', yes: yes ? 'Resolve' : 'Cancel alert', no: 'Back', danger: !yes,
      reason: { label: 'Note (optional)', min: 0, max: 2000 },
    });
    if (resolvedNote === null) return;
    await run(status, () => api(`/api/platform/rider-sos/${a.id}`, { method: 'PATCH', json: { status, resolvedNote: resolvedNote || undefined } }), yes ? 'Alert resolved' : 'Alert cancelled');
  };

  return (
    <Card tone={open ? 'danger' : undefined}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <Badge icon="warning" tone={open ? 'danger' : 'neutral'} text="SOS" />
        <Txt v="heading" translate="no" style={{ flexShrink: 1 }}>{who(a)}</Txt>
      </View>
      <Txt>{open ? `Started ${ago(a.triggeredAt)}` : dayClock(a.triggeredAt)}</Txt>
      {a.note ? <Txt translate="no">{a.note}</Txt> : null}
      {a.lat === null || a.lng === null ? <Txt color="muted">The phone sent no position.</Txt> : null}
      {open && a.delivery && <Txt color="muted">{seen ? 'Somebody of the staff has taken this on.' : 'Nobody has taken this on yet.'}</Txt>}
      {open && scope === 'r' && <Txt color="muted">Flavrly sees this alert too. Call the rider now.</Txt>}
      {!open && <Txt color="muted">{a.status === 'RESOLVED' ? 'Resolved' : 'Cancelled'}</Txt>}
      {a.resolvedNote ? <Txt color="muted" translate="no">{a.resolvedNote}</Txt> : null}
      {open && <CallButton phone={a.rider.phone} kind="primary" />}
      {open && may && !seen && <Button kind="danger" icon="hand-left" title="I am handling this" busy={busy === 'ack'} disabled={!!busy} onPress={() => void run('ack', () => api(`/api/platform/rider-sos/${a.id}/acknowledge`, { method: 'POST' }), 'Acknowledged. Call the rider now.')} />}
      {open && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {onMap && a.lat !== null && a.lng !== null && <Button style={{ flexGrow: 1 }} kind="outline" icon="map" title="Show on the map" onPress={onMap} />}
          {may && <Button style={{ flexGrow: 1 }} kind="success" icon="checkmark-circle" title="Resolve" busy={busy === 'RESOLVED'} disabled={!!busy} onPress={() => void close('RESOLVED')} />}
          {may && <Button style={{ flexGrow: 1 }} kind="outline" title="Cancel alert" busy={busy === 'CANCELLED'} disabled={!!busy} onPress={() => void close('CANCELLED')} />}
        </View>
      )}
    </Card>
  );
}

/** The active alerts over a map or list. One is shown whole; more open the list of alerts. `at` is the time of the last answer: the phone shakes each time while nobody has taken an alert on. */
export function SosBanner({ active, scope, at, onDone, onMap }: { active: Sos[]; scope: Scope; at?: number; onDone: () => void; onMap?: (a: Sos) => void }) {
  const router = useRouter();
  const [small, setSmall] = useState<string | null>(null);
  const loud = active.some((a) => !a.delivery?.acknowledgedAt);
  useEffect(() => { if (loud) haptic.warn(); }, [loud, at]);
  if (!active.length) return null;
  const first = active[0];
  const key = active.map((a) => a.id).join();
  return (
    <View accessibilityLiveRegion="assertive" style={{ paddingHorizontal: space.lg, gap: space.sm }}>
      {active.length === 1 && small !== key
        ? <>
            <SosCard alert={first} scope={scope} onDone={onDone} onMap={onMap && (() => { setSmall(key); onMap(first); })} />
            <Button small style={{ minHeight: 48 }} kind="plain" title="Make this smaller" onPress={() => setSmall(key)} />
          </>
        : <Button kind="danger" icon="warning" title={active.length === 1 ? `SOS from ${who(first)}` : `${active.length} riders need help now`}
            onPress={() => (active.length === 1 ? setSmall(null) : router.push(scope === 'r' ? '/r/riders/sos' : '/p/riders/sos'))} />}
    </View>
  );
}
