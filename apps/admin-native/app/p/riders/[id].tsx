import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Badge, Button, Card, Row, Screen, StatTile, Txt, useFeedback } from '@/components/ui';
import { ApproveSheet } from '@/components/riders/approve-sheet';
import { PauseSheet } from '@/components/riders/pause-sheet';
import { CallButton, Fact, saidBy } from '@/components/riders/parts';
import { api } from '@/lib/api';
import { confirmOwner } from '@/lib/app-lock';
import { day, dayClock } from '@/lib/format';
import { useSession } from '@/lib/session';
import { space, type Tone } from '@/lib/theme';
import { changed, useLoad } from '@/lib/use-load';

interface Rider {
  id: string; vehicleType: string | null; vehicleNumber: string | null; isOnline: boolean; currentLoad: number; rating: number | null; totalDeliveries: number; approvedAt: string | null;
  branch: { name: string } | null; active: boolean; paused: boolean;
  user: { id: string; name: string | null; phone: string | null; suspendedAt: string | null; deletedAt: string | null; isTestAccount: boolean };
  /** These only for a super admin. */
  recent?: { id: string; status: string; assignedAt: string; code: string; restaurantName: string }[]; deliveredToday?: number;
  suspendedReason?: string | null; documentsOk?: boolean; kycDocuments?: { type: string; status: string; expiresOn: string | null }[];
}
const words = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');
const DOC: Record<string, { text: string; tone: Tone }> = { APPROVED: { text: 'Approved', tone: 'success' }, REJECTED: { text: 'Rejected', tone: 'danger' } };

export default function PlatformRider() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { me } = useSession();
  const { ask, toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [pausing, setPausing] = useState(false);
  const [approving, setApproving] = useState(false);
  const load = useLoad<Rider>(`/api/app/admin/riders/platform/${id}`, { everyMs: 30_000, on: ['riders', 'approvals'] });
  const r = load.data;
  const decides = me?.role === 'SUPER_ADMIN' && !!r && !r.user.deletedAt;
  const stopped = !!r?.user.suspendedAt;

  const save = async (json: object, done: string, held = '') => {
    const a = await api<{ heldOrders?: number } | null>(`/api/platform/users/${r!.user.id}`, { method: 'PATCH', json });
    setPausing(false);
    if (a?.heldOrders) toast(held, 'danger');
    else toast(done);
    changed('riders');
    void load.reload();
  };
  const stop = (reason: string, block: boolean) => save({ suspended: true, pause: !block, suspendReason: reason }, block ? 'Account blocked. The rider is signed out everywhere.' : 'Rider paused. The rider got a message with the reason.',
    block ? 'Blocked. This rider still has an order on the way: choose another rider for it.' : 'Paused. This rider still has an order on the way: choose another rider for it.');
  const sure = async (title: string) => {
    const no = await confirmOwner(title);
    if (no) toast(no, 'danger');
    return no === null;
  };
  const change = async (block: boolean) => {
    if (!r || !(await sure(block ? 'Block rider' : 'Resume rider'))) return;
    const name = r.user.name ?? r.user.phone ?? 'this rider';
    const yes = await ask(block
      ? { title: `Block ${name} from signing in too?`, body: 'The rider is signed out of every device at once and cannot sign in. You can undo this.', yes: 'Block rider', danger: true }
      : { title: `Let ${name} work again?`, body: r.paused ? 'The rider can go on duty and get orders again.' : 'This account was blocked. The rider can sign in and go on duty again.', yes: 'Resume rider' });
    if (yes === null) return;
    setBusy(true);
    try { await (block ? stop(r.suspendedReason ?? '', true) : save({ suspended: false }, 'The rider can work again.')); } catch (e) { toast(saidBy(e), 'danger'); }
    setBusy(false);
  };

  return (
    <Screen back title="Rider" load={load}
      footer={decides ? !r.approvedAt && !stopped ? <Button icon="checkmark" title="Approve rider" onPress={() => setApproving(true)} />
        : <Button kind={stopped ? 'success' : 'danger'} icon={stopped ? 'play' : 'pause'} title={stopped ? 'Resume rider' : 'Pause rider'} busy={busy} onPress={() => (stopped ? void change(false) : void sure('Pause rider').then((yes) => { if (yes) setPausing(true); }))} /> : undefined}>
      {r && (
        <>
          <Txt v="display" translate="no">{r.user.name ?? 'Rider'}</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {r.user.deletedAt ? <Badge text="Deleted" />
              : stopped ? <Badge tone="danger" icon="pause" text={r.paused ? 'Paused' : 'Blocked'} />
              : !r.approvedAt ? <Badge tone="warning" icon="hourglass" text="Not approved" />
              : <Badge tone={r.isOnline ? 'success' : 'neutral'} icon={r.isOnline ? 'radio-button-on' : 'moon'} text={r.isOnline ? 'On duty' : 'Off duty'} />}
            {r.user.isTestAccount && <Badge tone="warning" text="Test" />}
          </View>
          {stopped && (
            <Card tone="danger">
              <Txt>{`Since ${dayClock(r.user.suspendedAt!)}`}</Txt>
              {r.suspendedReason ? <Txt translate="no">{r.suspendedReason}</Txt> : null}
              <Txt color="muted">{r.paused ? 'No orders. The rider can still sign in, see pay and write to support.' : 'Sign-in is blocked.'}</Txt>
              {decides && r.paused && <Button kind="outline" icon="lock-closed" title="Block sign-in too" disabled={busy} onPress={() => void change(true)} />}
            </Card>
          )}
          <CallButton phone={r.user.phone} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
            {r.deliveredToday !== undefined && <StatTile label="Delivered today" value={String(r.deliveredToday)} icon="checkmark-done" tone="success" />}
            <StatTile label="Orders now" value={String(r.currentLoad)} icon="bag-handle" tone="info" />
          </View>
          <Card>
            {r.user.phone && <Fact label="Phone" raw>{r.user.phone}</Fact>}
            {r.vehicleNumber || r.vehicleType ? <Fact label="Vehicle" raw>{[r.vehicleType, r.vehicleNumber].filter(Boolean).join(' ')}</Fact> : null}
            {r.branch && <Fact label="Restaurant" raw>{r.branch.name}</Fact>}
            <Fact label="Deliveries">{String(r.totalDeliveries)}</Fact>
            <Fact label="Rating">{r.rating === null ? 'No rating yet' : r.rating.toFixed(1)}</Fact>
            {r.approvedAt && <Fact label="Approved">{day(r.approvedAt)}</Fact>}
          </Card>
          {r.kycDocuments && (
            <Card>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: space.sm }}>
                <Txt v="heading" accessibilityRole="header">Documents</Txt>
                <Badge tone={r.documentsOk ? 'success' : 'warning'} icon={r.documentsOk ? 'checkmark-circle' : 'alert-circle'} text={r.documentsOk ? 'All approved' : 'Not complete'} />
              </View>
              {r.kycDocuments.map((d, i) => (
                <Row key={`${d.type}${i}`} title={words(d.type)} sub={d.expiresOn ? `Valid until ${day(d.expiresOn)}` : undefined} right={<Badge tone={DOC[d.status]?.tone ?? 'warning'} text={DOC[d.status]?.text ?? words(d.status)} />} />
              ))}
              {!r.kycDocuments.length && <Txt color="muted">The rider has sent no documents.</Txt>}
            </Card>
          )}
          {r.isOnline && me?.can.includes('ops:read') && <Button kind="outline" icon="map-outline" title="Show on the map" onPress={() => router.navigate(`/p/live?rider=${r.id}&t=${Date.now()}` as never)} />}
          <Button kind="outline" icon="analytics-outline" title="Work and phone history" onPress={() => router.push(`/p/fleet/insights/${r.id}` as never)} />
          {!!r.recent?.length && <Txt v="heading" accessibilityRole="header">Last orders</Txt>}
          {r.recent?.map((a) => <Row key={a.id} raw title={a.code} sub={`${a.restaurantName}, ${dayClock(a.assignedAt)}`} right={<Badge tone={a.status === 'DELIVERED' ? 'success' : 'neutral'} text={words(a.status)} />} />)}
        </>
      )}
      {pausing && r && <PauseSheet name={r.user.name ?? 'Rider'} onClose={() => setPausing(false)} pause={stop} />}
      {approving && r && <ApproveSheet name={r.user.name ?? 'Rider'} onClose={() => setApproving(false)} approve={async (dateOfBirth) => {
        await api(`/api/platform/riders/${r.id}`, { method: 'PATCH', json: { approve: true, dateOfBirth } });
        setApproving(false);
        toast('Rider approved. Please call the rider to tell them.');
        changed('riders', 'approvals');
        void load.reload();
      }} />}
    </Screen>
  );
}
