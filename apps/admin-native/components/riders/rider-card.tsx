/** The chosen rider in the panel of the map: how fresh the position is, the order, the road ahead, and what staff may do. */
import { useEffect } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Badge, Button, Card, IconButton, Toggle, Txt } from '@/components/ui';
import { ageText, isBusy, kmText, type ListRider } from '@/lib/map-core';
import type { RiderRoute, Scope } from '@/lib/map-data';
import { statusLabel } from '@/lib/orders';
import { useSession } from '@/lib/session';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';
import { CallButton, StateBadge } from './parts';
import { PhoneStatus } from './phone-status';
import type { AssignJob } from './assign-sheet';

interface Job {
  orderId: string; status: string;
  order: {
    code: string; status: string; customer: { name: string | null; phone: string | null };
    address: { line1: string; line2: string | null; city: string } | null;
    branch: { name: string; city: string; restaurant: { name: string } };
  };
  rider: { vehicleType: string | null; vehicleNumber: string | null; user: { phone: string | null } };
}

export function RiderCard({ rider, scope, now, route, following, trail, waiting, onFollow, onTrail, onMove, onGive, onClose }: {
  rider: ListRider; scope: Scope; now: number; route: RiderRoute | null; following: boolean; trail: boolean; /** Orders that wait for a rider. */ waiting: number;
  onFollow: () => void; onTrail: (on: boolean) => void; onMove: (j: AssignJob) => void; onGive: () => void; onClose: () => void;
}) {
  const router = useRouter();
  const { me } = useSession();
  const live = rider.live;
  const working = !!live && isBusy(live);
  const load = useLoad<Job | null>(working ? `/api/platform/riders/${rider.id}/active-order` : null, { everyMs: 15_000, on: ['riders', 'orders'] });
  const { reload } = load;
  // The order or the leg changed: the old answer is about something else.
  useEffect(() => { void reload(); }, [live?.status, live?.orderId, reload]);
  const job = working ? load.data : null;
  const phone = rider.phone ?? job?.rider.user.phone;
  // A restaurant has a details page only for its own riders; their number comes from that list.
  const more = scope === 'r' ? rider.phone !== null || rider.state === 'duty' || rider.state === 'off' : !!me?.can.includes('riders:read');

  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm }}>
        <View style={{ flex: 1, gap: space.xs }}>
          <Txt v="title" translate="no" accessibilityRole="header">{rider.name || 'Rider'}</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
            <StateBadge state={rider.state} />
            {working && rider.state !== 'busy' && <Badge text="Has an order" tone="info" icon="bag-handle" />}
            {rider.suspended && <Badge text="Paused" tone="danger" icon="pause" />}
            {rider.isTest && <Badge text="Test" tone="warning" />}
          </View>
        </View>
        <IconButton icon="close" label="Close this rider" onPress={onClose} />
      </View>

      {live ? (
        <View>
          <Txt v="strong" color={rider.state === 'late' || rider.state === 'lost' ? 'warning' : 'text'}>{`Position from ${ageText(live.at, now)}`}</Txt>
          <Txt v="small" color="muted">{`Last contact ${ageText(live.seenAt ?? live.at, now)}`}</Txt>
          {live.accuracyM !== undefined && <Txt v="small" color="muted">{`Accurate to ${Math.round(live.accuracyM)} m`}</Txt>}
        </View>
      ) : (
        <Txt color="muted">{rider.state === 'nogps' ? 'On duty, but the phone has sent no position. Location may be off.' : rider.state === 'duty' ? 'On duty. You see the place while the rider has an order of yours.' : rider.last ? `Off duty. Last place from ${ageText(rider.last.at, now)}. The rider may be somewhere else now.` : 'Off duty. The place is not shown.'}</Txt>
      )}

      {working && live && (
        <Card tone="info">
          <Txt v="strong">{live.status === 'PICKED_UP' ? 'To the customer' : live.status === 'ACCEPTED' ? 'To the restaurant' : 'Was asked, has not accepted yet'}</Txt>
          {route && <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.md }}>
            <Txt v="title" num>{`${route.min} min`}</Txt>
            <Txt v="title" num color="muted">{kmText(route.km)}</Txt>
          </View>}
          {route?.estimate && <Txt v="small" color="muted">Estimate in a straight line. The road is longer.</Txt>}
          {route && (rider.state === 'late' || rider.state === 'lost') && <Txt v="small" color="muted">Counted from the old position.</Txt>}
          {job && (
            <>
              <Txt v="strong" translate="no">{job.order.code}</Txt>
              <Txt>{statusLabel(job.order.status)}</Txt>
              <Txt translate="no">{`${job.order.branch.restaurant.name}, ${job.order.branch.name}`}</Txt>
              {job.order.address && <Txt translate="no" color="muted">{[job.order.address.line1, job.order.address.line2, job.order.address.city].filter(Boolean).join(', ')}</Txt>}
            </>
          )}
          {(live.activeOrders ?? 0) > 1 && <Txt v="small">{`${live.activeOrders} orders in all`}</Txt>}
        </Card>
      )}
      {working && load.error && load.error.status !== 404 && <Txt v="small" color="danger">{load.error.message}</Txt>}

      <CallButton phone={phone} />
      {job?.order.customer.phone && <CallButton phone={job.order.customer.phone} title="Call the customer" />}
      {live && <Button kind={following ? 'primary' : 'outline'} icon={following ? 'locate' : 'locate-outline'} title={following ? 'Stop following' : 'Follow on the map'} onPress={onFollow} />}
      {job && <Button kind="outline" icon="receipt-outline" title="Open the order" onPress={() => router.push(`/${scope}/orders/${job.orderId}` as never)} />}
      {scope === 'p' && me?.role === 'SUPER_ADMIN' && job && <Button kind="outline" icon="swap-horizontal" title="Give the order to another rider" onPress={() => onMove({ orderId: job.orderId, code: job.order.code, move: true, fromRider: rider.id })} />}
      {scope === 'r' && waiting > 0 && !working && rider.state === 'duty' && <Button icon="bag-add" title="Give a waiting order" onPress={onGive} />}
      {scope === 'p' && rider.state !== 'off' && <PhoneStatus rider={rider} now={now} />}
      {more && <Button kind="plain" icon="person-circle-outline" title="Rider details" onPress={() => router.push(`/${scope}/riders/${rider.id}` as never)} />}
      {working && <Toggle title="Show the way so far" sub="Each look is written to the audit log." value={trail} onChange={onTrail} />}
    </View>
  );
}
