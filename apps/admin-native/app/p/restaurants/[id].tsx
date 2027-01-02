import { useState } from 'react';
import { Linking, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { notApproved, ownerNoticeText, restaurantActions, restaurantLook, waitingToGoLive, type OwnerNotice, type RestaurantAction } from '@/components/platform/rules';
import { Badge, Button, Card, Chips, Field, Row, Screen, Sheet, StatTile, Txt, useFeedback } from '@/components/ui';
import { api, API_BASE, ApiError } from '@/lib/api';
import { confirmOwner } from '@/lib/app-lock';
import { clock, day, dayClock, money } from '@/lib/format';
import { PAUSE_REASONS, PAUSE_TIMES, pausedText } from '@/lib/orders';
import { useSession } from '@/lib/session';
import { space, useTheme } from '@/lib/theme';
import { changed, useLoad } from '@/lib/use-load';

interface Branch {
  id: string; name: string; line1: string; city: string; postalCode: string; serviceRadiusKm: number; isActive: boolean; pause: { until: string | null; reason: string | null } | null;
  fssaiLicenseNumber: string | null; fssaiExpiresOn: string | null; fssaiCheckedOn: string | null; fssaiLicenseImageUrl: string | null; fssaiIssue: string | null; _count: { menuItems: number; orders: number };
}
interface Detail {
  restaurant: {
    id: string; slug: string; name: string; tagline: string | null; cuisine: string | null; status: string; approvedAt: string | null; deletedAt: string | null; rejectedReason: string | null; commissionPct: string;
    owner: { name: string | null; email: string | null; phone: string | null }; parent: { id: string; name: string } | null; children: { id: string; name: string; status: string }[];
    branches: Branch[]; members: { user: { id: string; name: string | null; email: string | null; role: string } }[];
  };
  today: { orders: number; sales: number }; metrics30d: { orders: number; gmv: number }; ownerEmailUnconfirmed: boolean;
  topItems: { id: string; name: string; soldQty: number; price: number }[]; failingChecks: { key: string; label: string; detail: string }[];
}
interface Step { title: string; body: string; yes: string; path: string; json?: object; danger?: boolean; reason?: boolean }
const steps = (name: string, slug: string): Record<RestaurantAction, Step & { button: string; kind: 'primary' | 'outline' | 'danger' | 'success'; icon: 'checkmark' | 'rocket' | 'close' | 'play' | 'refresh' | 'ban' | 'archive' }> => ({
  approve: { button: 'Approve', kind: 'success', icon: 'checkmark', path: 'approve', title: `Approve ${name}?`, body: 'This opens the setup guide for the owner. Customers see the restaurant only after Go live is pressed.', yes: 'Approve' },
  goLive: { button: 'Go live', kind: 'success', icon: 'rocket', path: 'approve', json: { goLive: true }, title: `Open ${name} to customers now?`, body: 'They can see it and order from it at once.', yes: 'Go live' },
  reactivate: { button: 'Open it again', kind: 'success', icon: 'play', path: 'approve', title: `Open ${name} again?`, body: 'Customers can see it and order from it at once.', yes: 'Open it again' },
  restore: { button: 'Restore', kind: 'primary', icon: 'refresh', path: 'restore', title: `Restore ${name}?`, body: 'It comes back as suspended. Customers see it after you open it again.', yes: 'Restore' },
  reject: { button: 'Reject', kind: 'outline', icon: 'close', path: 'reject', title: `Reject ${name}?`, body: 'The owner is told, and sees your reason.', yes: 'Reject', danger: true, reason: true },
  suspend: { button: 'Suspend', kind: 'danger', icon: 'ban', path: 'suspend', title: `Suspend ${name}?`, body: 'Customers can no longer see it or order from it. You can open it again later.', yes: 'Suspend', danger: true },
  archive: { button: 'Archive', kind: 'outline', icon: 'archive', path: 'archive', title: `Archive ${name}?`, body: `It is hidden from customers and its web address /r/${slug} becomes free. No data is deleted, and it can be restored.`, yes: 'Archive', danger: true },
});
const big = { minHeight: 48 } as const;
const go = (url: string) => void Linking.openURL(url).catch(() => {});

export default function RestaurantPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { me } = useSession();
  const { ask, toast } = useFeedback();
  const load = useLoad<Detail>(`/api/app/admin/platform/restaurants/${id}`, { everyMs: 30_000, on: ['approvals', 'orders'] });
  const [busy, setBusy] = useState<string | null>(null);
  const [pausing, setPausing] = useState<Branch | null>(null);
  const d = load.data;
  const r = d?.restaurant;
  const manage = !!me?.can.includes('restaurants:write');
  // Only an assistant may ask for a confidential action, and a super admin then decides.
  const request = me?.role === 'ADMIN_ASSIST';
  const actions = r ? restaurantActions(r, { manage, request }) : [];
  const step = r ? steps(r.name, r.slug) : null;
  const main = actions.find((a) => ['approve', 'goLive', 'reactivate', 'restore'].includes(a));

  const run = async (key: string, call: () => Promise<void>) => {
    setBusy(key);
    try { await call(); return true; } catch (e) { toast((e as ApiError).message, 'danger'); return false; } finally { changed('approvals', 'orders'); await load.reload(); setBusy(null); }
  };
  const act = async (a: RestaurantAction) => {
    const s = step![a];
    if (!request && (a === 'suspend' || a === 'archive')) {
      const no = await confirmOwner(s.title);
      if (no !== null) { if (no) toast(no, 'danger'); return; }
    }
    const reason = await ask({
      title: s.title, body: request ? `${s.body} A super admin must approve it first. Until then nothing changes.` : s.body, yes: request ? 'Ask for approval' : s.yes, danger: s.danger,
      ...(s.reason ? { reason: { label: 'Reason for the owner', min: 3, max: 500 } } : {}),
    });
    if (reason === null) return;
    await run(a, async () => {
      const x = await api<{ pending?: boolean; alreadyPending?: boolean; ownerNotice?: OwnerNotice | null; addressTaken?: string | null } | null>(`/api/platform/restaurants/${id}/${s.path}`, { method: 'POST', json: s.reason ? { reason } : s.json, timeoutMs: 60_000 });
      if (x?.pending) return toast(x.alreadyPending ? 'This is already waiting for approval.' : 'Sent for approval.', 'info');
      const told = x?.ownerNotice && ownerNoticeText(x.ownerNotice);
      if (told && !told.reached) return void ask({ title: 'Saved, but the owner was not told', body: `Please phone them. ${told.text}`, yes: 'OK', no: 'Close' });
      if (x?.addressTaken) return void ask({ title: 'Restored with a new web address', body: 'Another restaurant now uses the old one. Set a new address under Edit details before you open it again.', yes: 'OK', no: 'Close' });
      toast(told ? 'Saved. The owner was told.' : 'Done');
    });
  };
  const resume = async (b: Branch) => {
    if ((await ask({ title: `Resume ${b.name}?`, body: 'Customers can order again at once, within its opening hours.', yes: 'Resume orders' })) === null) return;
    await run(b.id, async () => { await api(`/api/app/admin/platform/restaurants/${id}/branches/${b.id}/pause`, { method: 'DELETE' }); toast('Pause ended'); });
  };

  return (
    <Screen title={r?.name ?? 'Restaurant'} sub={r ? r.tagline ?? r.cuisine ?? undefined : undefined} back load={load}
      footer={main && step && <Button title={step[main].button} icon={step[main].icon} kind={step[main].kind} busy={busy === main} disabled={!!busy} onPress={() => act(main)} />}>
      {d && r && step && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Badge text={restaurantLook(r).label} tone={restaurantLook(r).tone} />
            <Badge text={`Commission ${Number(r.commissionPct)}%`} />
          </View>
          {r.status === 'REJECTED' && r.rejectedReason ? <Card tone="danger"><Txt v="strong" color="danger">Why it was rejected</Txt><Txt translate="no">{r.rejectedReason}</Txt></Card> : null}
          {waitingToGoLive(r) && <Card tone="info"><Txt>Approved. Customers cannot see it yet. It opens when the owner or a super admin presses Go live.</Txt></Card>}
          {d.ownerEmailUnconfirmed && notApproved(r) && <Card tone="warning"><Txt>The email of the owner is not confirmed. Call the restaurant to check that it is them before you approve.</Txt></Card>}
          {manage && d.failingChecks.length > 0 && (
            <Card tone="warning">
              <Txt v="strong" color="warning">These checks still fail. The owner cannot go live until they are fixed.</Txt>
              {d.failingChecks.map((c) => <View key={c.key}><Txt v="strong">{c.label}</Txt><Txt v="small">{c.detail}</Txt></View>)}
            </Card>
          )}

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
            <StatTile label="Orders today" value={d.today.orders.toLocaleString('en-IN')} sub={money(d.today.sales)} icon="receipt" tone="primary" onPress={() => router.navigate({ pathname: '/p/orders', params: { restaurantId: r.id, day: 'today', at: String(Date.now()) } })} />
            <StatTile label="Last 30 days" value={d.metrics30d.orders.toLocaleString('en-IN')} sub={money(d.metrics30d.gmv)} icon="calendar" />
          </View>

          {manage && !r.deletedAt && <Button kind="outline" icon="create-outline" title="Edit details" onPress={() => router.push(`/p/setup/restaurant/${r.id}`)} />}

          <Txt v="heading" accessibilityRole="header" style={{ marginTop: space.sm }}>Branches</Txt>
          {r.branches.length === 0 && <Card><Txt color="muted">No branch yet.</Txt></Card>}
          {r.branches.map((b) => <BranchCard key={b.id} b={b} busy={busy === b.id} manage={manage && !r.deletedAt} onPause={() => setPausing(b)} onResume={() => resume(b)} />)}

          <Card>
            <Txt v="heading" accessibilityRole="header">Owner</Txt>
            <Txt v="strong" translate="no">{r.owner.name ?? '—'}</Txt>
            {r.owner.email ? <Txt translate="no" selectable>{r.owner.email}</Txt> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {r.owner.phone ? <Button small style={big} kind="soft" icon="call" title="Call the owner" onPress={() => go(`tel:${r.owner.phone}`)} /> : null}
              {r.owner.email ? <Button small style={big} kind="soft" icon="mail" title="Write an email" onPress={() => go(`mailto:${r.owner.email}`)} /> : null}
            </View>
          </Card>
          {r.members.length > 0 && (
            <Card>
              <Txt v="heading" accessibilityRole="header">Team</Txt>
              {r.members.map((m) => <Row key={m.user.id} raw title={m.user.name ?? m.user.email ?? '—'} sub={m.user.name && m.user.email ? m.user.email : undefined} right={<Badge text={m.user.role === 'KITCHEN' ? 'Kitchen' : 'Admin'} />} />)}
            </Card>
          )}
          {(r.parent || r.children.length > 0) && (
            <Card>
              <Txt v="heading" accessibilityRole="header">Group</Txt>
              {r.parent && <Row raw title={r.parent.name} icon="git-network" onPress={() => router.push(`/p/restaurants/${r.parent!.id}`)} right={<Badge text="Main restaurant" />} />}
              {r.children.map((x) => <Row key={x.id} raw title={x.name} icon="storefront" onPress={() => router.push(`/p/restaurants/${x.id}`)} />)}
            </Card>
          )}
          {d.topItems.length > 0 && (
            <Card>
              <Txt v="heading" accessibilityRole="header">Top dishes, last 30 days</Txt>
              {d.topItems.map((i) => <View key={i.id} accessible style={{ flexDirection: 'row', gap: space.md, paddingVertical: space.sm }}><Txt v="strong" translate="no" style={{ flex: 1 }}>{i.name}</Txt><Txt num color="muted">{`${i.soldQty} sold`}</Txt></View>)}
            </Card>
          )}
          {actions.some((a) => a !== main) && (
            <Card>
              <Txt v="heading" accessibilityRole="header">Change its state</Txt>
              {request && <Txt v="small" color="muted">Suspend and Archive are sent to a super admin. Nothing changes until they approve.</Txt>}
              {actions.filter((a) => a !== main).map((a) => <Button key={a} title={step[a].button} icon={step[a].icon} kind={step[a].kind} busy={busy === a} disabled={!!busy} onPress={() => act(a)} />)}
            </Card>
          )}
          {pausing && <PauseSheet branch={pausing} onClose={() => setPausing(null)}
            send={async (minutes, reason) => {
              const done = await run(pausing.id, async () => { await api(`/api/app/admin/platform/restaurants/${id}/branches/${pausing.id}/pause`, { json: { minutes, reason } }); toast('Orders are paused'); });
              if (done) setPausing(null);
            }} />}
        </>
      )}
    </Screen>
  );
}

function BranchCard({ b, busy, manage, onPause, onResume }: { b: Branch; busy: boolean; manage: boolean; onPause: () => void; onResume: () => void }) {
  const { c } = useTheme();
  const until = b.pause?.until;
  const scan = b.fssaiLicenseImageUrl;
  return (
    <Card>
      <Txt v="heading" translate="no">{b.name}</Txt>
      {b.isActive ? <Badge text="Taking orders" tone="success" icon="checkmark-circle" />
        : b.pause ? <Badge text={until ? `Paused until ${day(until) === day(new Date()) ? clock(until) : dayClock(until)}` : 'Paused until somebody resumes it'} tone="warning" icon="pause" />
          : <Badge text="Switched off in its settings" tone="danger" icon="power" />}
      {b.pause?.reason ? <Txt v="small">{b.pause.reason}</Txt> : null}
      <Txt color="muted" translate="no" selectable>{`${b.line1}, ${b.city} ${b.postalCode}`}</Txt>
      <Txt v="small" color="muted">{`${b._count.menuItems} dishes, ${b._count.orders} orders, delivers up to ${b.serviceRadiusKm} km`}</Txt>
      <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
        <Ionicons name={b.fssaiIssue ? 'alert-circle' : 'shield-checkmark'} size={18} color={b.fssaiIssue ? c.danger : c.success} />
        <View style={{ flex: 1 }}>
          {b.fssaiLicenseNumber ? <Txt v="small">{`FSSAI ${b.fssaiLicenseNumber}`}</Txt> : null}
          {b.fssaiIssue ? <Txt v="small" color="danger">{b.fssaiIssue}</Txt> : b.fssaiExpiresOn ? <Txt v="small" color="muted">{`Valid until ${day(b.fssaiExpiresOn)}`}</Txt> : b.fssaiCheckedOn ? <Txt v="small" color="muted">{`No end date, checked on ${day(b.fssaiCheckedOn)}`}</Txt> : null}
        </View>
      </View>
      {scan ? <Button small style={big} kind="outline" icon="document" title="See the licence" onPress={() => go(new URL(scan, API_BASE).href)} /> : null}
      {manage && (b.isActive
        ? <Button kind="outline" icon="pause" title="Pause orders" busy={busy} onPress={onPause} />
        : b.pause && <Button kind="success" icon="play" title="Resume orders" busy={busy} onPress={onResume} />)}
    </Card>
  );
}

function PauseSheet({ branch, onClose, send }: { branch: Branch; onClose: () => void; send: (minutes: 15 | 30 | 60 | null, reason: string) => Promise<void> }) {
  const [reason, setReason] = useState(PAUSE_REASONS[0]!);
  const [other, setOther] = useState('');
  const [minutes, setMinutes] = useState('15');
  const [busy, setBusy] = useState(false);
  const length = PAUSE_TIMES.find((t) => String(t.minutes) === minutes)!.minutes;
  const why = reason === 'Other' ? other.trim() : reason;
  const edge = { marginHorizontal: -space.lg } as const;
  return (
    <Sheet open onClose={onClose} title="Pause orders" busy={busy}>
      <Txt v="strong" translate="no">{branch.name}</Txt>
      <Txt v="strong">For how long</Txt>
      <View style={edge}><Chips value={minutes} onChange={setMinutes} items={PAUSE_TIMES.map((t) => ({ id: String(t.minutes), label: t.label }))} /></View>
      <Txt v="strong">Reason</Txt>
      <View style={edge}><Chips value={reason} onChange={setReason} items={PAUSE_REASONS.map((x) => ({ id: x, label: x }))} /></View>
      {reason === 'Other' && <Field label="What is the reason?" value={other} onChangeText={setOther} maxLength={200} />}
      <Card tone="warning"><Txt v="small" color="muted">Customers will read</Txt><Txt>{pausedText(length)}</Txt></Card>
      <Button kind="danger" icon="pause" title="Pause orders" busy={busy} disabled={why.length < 3} onPress={async () => { setBusy(true); await send(length, why); setBusy(false); }} />
    </Sheet>
  );
}
