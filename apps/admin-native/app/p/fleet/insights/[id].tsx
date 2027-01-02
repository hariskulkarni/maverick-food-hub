import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { FleetMap } from '@/components/fleet/map';
import { Badges, Tiles, useTableFile } from '@/components/fleet/parts';
import { Note, Segments } from '@/components/menu/parts';
import { CallButton, Fact } from '@/components/riders/parts';
import { PhoneStatus } from '@/components/riders/phone-status';
import { useQuickActions } from '@/components/shell';
import { Badge, Button, Card, Row, Screen, Sheet, StatTile, Txt, type IconName } from '@/components/ui';
import { CHECKED, metres, spanText, STRANGE, todayIst, VERDICT, words } from '@/lib/fleet';
import { dayClock } from '@/lib/format';
import { t } from '@/lib/i18n';
import { ageText, signalOf } from '@/lib/map-core';
import { useNow } from '@/lib/map-data';
import { deviceReason, type DeviceHealth } from '@/lib/map-device';
import { radius, space, useTheme, type Tone } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Stats { onlineMs: number; deliveries: number; distanceM: number; avgSpeedKph: number | null; idleMs: number; signalLost: number; autoOffline: number }
interface Insights {
  integrity: {
    status: string; offersPaused: boolean; shift: { mockPingCount: number; spoofEventCount: number; spoofScore: number }; integrity: { configured: boolean; verdict: string; detail: string | null };
    flagged: { at: string; reason: string | null } | null; review: { at: string } | null; events: { id: string; kind: string; reason: string | null; at: string }[];
  } | null;
  rider: { name: string | null; phone: string | null; vehicleType: string | null; vehicleNumber: string | null; branch: string | null; agreement: { version: string; at: string } | null };
  status: { isOnline: boolean; signalLost: boolean; signalLostAt: string | null; lastSeenAt: string | null; lastLocationAt: string | null; gpsEnabled: boolean | null };
  lastLocation: { lat: number; lng: number; at: string | null } | null;
  health: DeviceHealth | null; deviceHistory: { at: string; networkType: string | null; batteryLevel: number | null; charging: boolean | null }[];
  stats: { today: Stats; week: Stats; pingsTruncated: boolean };
  timeline: { id: string; type: string; source: string | null; at: string }[];
  deliveries: { assignmentId: string; orderCode: string; branch: string | null; status: string; acceptedAt: string; summary: { distanceM: number; durationSec: number; maxGapSec: number } | null }[];
}
const EVENT: Record<string, { text: string; tone: Tone; icon: IconName }> = {
  ONLINE: { text: 'Went on duty', tone: 'success', icon: 'play' }, OFFLINE: { text: 'Went off duty', tone: 'neutral', icon: 'moon' }, AUTO_OFFLINE: { text: 'Set off duty: the app was silent', tone: 'danger', icon: 'cloud-offline' },
  SIGNAL_LOST: { text: 'Signal lost on a delivery', tone: 'warning', icon: 'cloud-offline' }, SIGNAL_REGAINED: { text: 'Signal is back', tone: 'info', icon: 'cloud-done' },
};
const SOURCE: Record<string, string> = { rider: 'By the rider', logout: 'Signed out', kyc_expiry: 'A document expired', suspended: 'Account paused or blocked', heartbeat_sweep: 'By the signal check', heartbeat: 'By the signal check', location: 'By a new position' };
const NET: Record<string, string> = { CELLULAR: 'Mobile data', WIFI: 'Wi-Fi', NONE: 'No connection' };
const FILES: [string, string][] = [['timeline', 'On and off duty'], ['deliveries', 'Deliveries and distance'], ['device', 'Phone, network and battery']];
const FEW = 10;

export default function RiderInsights() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { c } = useTheme();
  const now = useNow(30_000);
  const files = useTableFile();
  // The server writes down who looked, so nothing is asked again on a timer.
  const load = useLoad<Insights>(`/api/platform/riders/${id}/insights`);
  const [range, setRange] = useState<'today' | 'week'>('today');
  const [more, setMore] = useState({ deliveries: false, timeline: false, phone: false });
  const [choosing, setChoosing] = useState(false);
  useQuickActions([
    { icon: 'download', label: 'Download the last 7 days', onPress: () => setChoosing(true) },
    { icon: 'person', label: 'Open this rider', onPress: () => router.push(`/p/riders/${id}` as never) },
  ]);

  const d = load.data;
  const on = !!d?.status.isOnline;
  const seen = d?.status.lastSeenAt ?? undefined;
  const heard = signalOf({ seenAt: seen, at: seen }, now) === 'live';
  const s = d?.stats[range];
  const i = d?.integrity;
  const way = (what: string) => router.push(`/p/fleet/insights/way?id=${id}&${what}` as never);

  return (
    <Screen back title="Work and phone history" load={load}>
      {d && s && (
        <>
          <Txt v="display" translate="no">{d.rider.name ?? d.rider.phone ?? 'Rider'}</Txt>
          <Badges>
            <Badge text={on ? 'On duty' : 'Off duty'} tone={on ? 'success' : 'neutral'} icon={on ? 'radio-button-on' : 'moon'} />
            {on && d.status.signalLost && <Badge text="Signal lost" tone="warning" icon="cloud-offline" />}
          </Badges>
          <CallButton phone={d.rider.phone} />
          <Card>
            {d.rider.phone ? <Fact label="Phone" raw>{d.rider.phone}</Fact> : null}
            <Fact label="Vehicle" raw>{[d.rider.vehicleType, d.rider.vehicleNumber].filter(Boolean).join(' ') || '—'}</Fact>
            {d.rider.branch ? <Fact label="Restaurant" raw>{d.rider.branch}</Fact> : null}
            <Fact label="Last contact">{seen ? ageText(seen, now) : 'No contact yet'}</Fact>
            <Fact label="Rider agreement">{d.rider.agreement ? `Accepted on ${dayClock(d.rider.agreement.at)}` : 'Not accepted yet'}</Fact>
            {d.rider.agreement && <Fact label="Version of the agreement" raw>{d.rider.agreement.version}</Fact>}
          </Card>

          {on ? (
            <Card>
              <Txt v="heading" accessibilityRole="header">Last position</Txt>
              {d.lastLocation ? (
                <>
                  {/* Still: inside a page that scrolls, a moving map would catch the finger. */}
                  <View pointerEvents="none" style={{ height: 200, borderRadius: radius.md, overflow: 'hidden' }}><FleetMap spots={[{ lat: d.lastLocation.lat, lng: d.lastLocation.lng, name: '', kind: 'here' }]} /></View>
                  {d.lastLocation.at ? <Txt v="small" color="muted">{`From ${ageText(d.lastLocation.at, now)}`}</Txt> : null}
                </>
              ) : <Txt color="muted">No position yet.</Txt>}
              {d.status.gpsEnabled === false && <Txt v="small" color="danger">The location of the phone is off.</Txt>}
              {d.status.signalLostAt ? <Txt v="small" color="warning">{`Signal lost since ${dayClock(d.status.signalLostAt)}`}</Txt> : null}
              <Button kind="soft" icon="map" title="Open the live map" onPress={() => router.push(`/p/live?rider=${id}` as never)} />
              <Button kind="soft" icon="footsteps" title="Way of the last 12 hours" onPress={() => way('shift=1')} />
            </Card>
          ) : <Note tone="neutral">The position shows only while the rider is on duty.</Note>}

          <Segments label="Work of this rider" value={range} options={[{ id: 'today', label: 'Today' }, { id: 'week', label: 'Last 7 days' }]} onChange={setRange} />
          <Tiles>
            <StatTile label="On duty" value={spanText(s.onlineMs)} icon="time" />
            <StatTile label="Deliveries" value={String(s.deliveries)} icon="bag-check" tone="success" />
            <StatTile label="Distance" value={metres(s.distanceM)} icon="navigate" />
            <StatTile label="Average speed" value={s.avgSpeedKph ? `${s.avgSpeedKph} km/h` : '—'} icon="speedometer" />
            <StatTile label="Without an order" value={spanText(s.idleMs)} icon="cafe" />
            <StatTile label="Signal lost" value={String(s.signalLost + s.autoOffline)} sub={`${s.signalLost} on a delivery`} icon="cloud-offline" tone={s.signalLost + s.autoOffline ? 'warning' : 'neutral'} />
          </Tiles>
          {d.stats.pingsTruncated && <Txt v="small" color="warning">The distance counts only the first part of the week.</Txt>}

          <Card>
            <Txt v="heading" accessibilityRole="header">Deliveries of the last 7 days</Txt>
            {!d.deliveries.length && <Txt color="muted">No deliveries.</Txt>}
            {d.deliveries.slice(0, more.deliveries ? undefined : FEW).map((x) => (
              <View key={x.assignmentId} style={{ gap: space.xs, paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: c.border }}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
                  <Txt v="strong" num translate="no">{x.orderCode}</Txt>
                  <Badge text={words(x.status)} tone={x.status === 'DELIVERED' ? 'success' : 'neutral'} />
                </View>
                {x.branch ? <Txt v="small" color="muted" translate="no">{x.branch}</Txt> : null}
                <Txt v="small" color="muted">{`Accepted on ${dayClock(x.acceptedAt)}`}</Txt>
                {x.summary ? <><Txt v="small">{`Distance: ${metres(x.summary.distanceM)}`}</Txt><Txt v="small">{`Time: ${spanText(x.summary.durationSec * 1000)}`}</Txt></> : null}
                {x.summary && x.summary.maxGapSec >= 60 ? <Txt v="small" color="warning">{`Longest time without a position: ${spanText(x.summary.maxGapSec * 1000)}`}</Txt> : null}
                <Button kind="soft" icon="play" title="Show the way" onPress={() => way(`assignment=${x.assignmentId}`)} />
              </View>
            ))}
            {d.deliveries.length > FEW && !more.deliveries && <Button kind="plain" title={`Show all ${d.deliveries.length}`} onPress={() => setMore({ ...more, deliveries: true })} />}
          </Card>

          <Card>
            <Txt v="heading" accessibilityRole="header">On and off duty, last 7 days</Txt>
            {!d.timeline.length && <Txt color="muted">No changes.</Txt>}
            {d.timeline.slice(0, more.timeline ? undefined : FEW).map((e) => {
              const k = EVENT[e.type] ?? { text: words(e.type), tone: 'neutral' as const, icon: 'ellipse' as const };
              return <Row key={e.id} icon={k.icon} tone={k.tone} title={k.text} sub={e.source ? `${dayClock(e.at)}. ${t(SOURCE[e.source] ?? words(e.source))}` : dayClock(e.at)} />;
            })}
            {d.timeline.length > FEW && !more.timeline && <Button kind="plain" title={`Show all ${d.timeline.length}`} onPress={() => setMore({ ...more, timeline: true })} />}
          </Card>

          <PhoneStatus now={now} rider={{ id, name: '', phone: null, vehicle: null, state: 'off', live: null, device: d.health, reason: on ? deviceReason(d.health, heard) : null }} />
          {d.deviceHistory.length > 0 && (
            <Card>
              <Txt v="heading" accessibilityRole="header">Network and battery before</Txt>
              {d.deviceHistory.slice(0, more.phone ? undefined : FEW).map((h) => (
                <Fact key={h.at} label={dayClock(h.at)}>{`${h.networkType ? t(NET[h.networkType] ?? words(h.networkType)) : '—'}, ${h.batteryLevel === null ? '—' : `${h.batteryLevel}%`}${h.charging ? ' ⚡' : ''}`}</Fact>
              ))}
              {d.deviceHistory.length > FEW && !more.phone && <Button kind="plain" title={`Show all ${d.deviceHistory.length}`} onPress={() => setMore({ ...more, phone: true })} />}
            </Card>
          )}

          {i && (
            <Card>
              <Txt v="heading" accessibilityRole="header">False positions</Txt>
              <Badges>
                <Badge text={CHECKED[i.status] ?? words(i.status)} tone={i.status === 'FLAGGED' ? 'danger' : 'neutral'} />
                {i.offersPaused && <Badge text="New orders paused" tone="danger" icon="pause" />}
              </Badges>
              <Fact label="False positions in this shift">{String(i.shift.mockPingCount)}</Fact>
              <Fact label="Strange movements">{String(i.shift.spoofEventCount)}</Fact>
              <Fact label="Score">{String(i.shift.spoofScore)}</Fact>
              <Fact label="Device check">{i.integrity.configured ? VERDICT[i.integrity.verdict] ?? words(i.integrity.verdict) : 'Not set up'}</Fact>
              {i.flagged && <Txt v="small" color="muted">{`On the list since ${dayClock(i.flagged.at)}`}</Txt>}
              {i.flagged?.reason ? <Txt v="small" translate="no">{i.flagged.reason}</Txt> : null}
              {i.review && <Txt v="small" color="muted">{`Looked at ${dayClock(i.review.at)}`}</Txt>}
              {i.events.slice(0, 10).map((e) => <View key={e.id} style={{ gap: 2 }}><Txt v="small">{STRANGE[e.kind] ?? words(e.kind)}</Txt>{e.reason ? <Txt v="small" color="muted" translate="no">{e.reason}</Txt> : null}<Txt v="small" color="muted">{dayClock(e.at)}</Txt></View>)}
              {!i.events.length && <Txt v="small" color="muted">Nothing strange was recorded. Only the position at work is checked, never the private use of the phone.</Txt>}
              {i.status === 'FLAGGED' && <Button kind="outline" title="Open the list" onPress={() => router.push('/p/fleet/integrity' as never)} />}
            </Card>
          )}
        </>
      )}
      <Sheet open={choosing} onClose={() => setChoosing(false)} title="Download the last 7 days">
        <Txt color="muted">The server writes down who downloads. The positions are kept for 90 days and the phone history for 30 days.</Txt>
        {[...FILES, ...(on ? [['breadcrumbs', 'Positions'] as [string, string]] : [])].map(([kind, title]) => <Row key={kind} icon="document-outline" title={title} sub="CSV file" onPress={() => { setChoosing(false); void files.get(`/api/platform/riders/${id}/insights/export?kind=${kind}`, `flavrly-rider-${kind}-${todayIst()}.csv`); }} />)}
      </Sheet>
      {files.sheet}
    </Screen>
  );
}
