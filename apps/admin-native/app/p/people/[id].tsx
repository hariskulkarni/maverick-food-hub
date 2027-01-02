import { useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Pick, Segments, Tick } from '@/components/menu/parts';
import { big, Head, PasswordField, RoleBadge, ShownOnce, useSteps, Wrap } from '@/components/people/parts';
import { isPaused, MAX_WALLET, MIN_PASSWORD, personLook, readAmount, ROLE, roleLabel, TOTP_ROLES } from '@/components/people/rules';
import { Fact } from '@/components/riders/parts';
import { Badge, Button, Card, Field, Row, Screen, Sheet, StatTile, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { day, dayClock, money } from '@/lib/format';
import { newId } from '@/lib/phone-order';
import { useSession } from '@/lib/session';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Profile {
  user: { id: string; name: string | null; email: string | null; phone: string | null; role: string; createdAt: string; suspendedAt: string | null; suspendedReason: string | null; deletedAt: string | null; totpEnrolled: boolean; mustChangePassword: boolean; hasPassword: boolean };
  orders: { id: string; code: string; status: string; total: string; placedAt: string; branch: { restaurant: { name: string } } }[];
  wallet: { balance: string } | null; loyalty: { pointsBalance: number; lifetimeEarn: number } | null;
  addresses: { id: string; label: string | null; line1: string; line2: string | null; city: string; postalCode: string }[];
  notifications: { id: string; channel: string; subject: string | null; template: string | null; status: string; createdAt: string }[];
  riderProfile: { id: string; isOnline: boolean; pausedAt: string | null; vehicleType: string; vehicleNumber: string | null; totalDeliveries: number; totalEarnings: string; rating: number | null } | null;
  lifetime: { gmv: number; orderCount: number };
}
interface Activity {
  sessions: { id: string; createdAt: string; lastSeenAt: string | null; revokedAt: string | null; revokedReason: string | null; ipAddress: string | null; userAgent: string | null }[];
  events: { id: string; action: string; actorId: string | null; actorRole: string | null; createdAt: string; after: { reason?: string } | null }[];
}
type Open = 'stop' | 'password' | 'role' | 'wallet' | null;
const go = (url: string) => void Linking.openURL(url).catch(() => {});
const orderTone = (s: string) => (s === 'DELIVERED' ? 'success' : /CANCEL|FAIL|REFUND/.test(s) ? 'danger' : 'info');

export default function PersonPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { me } = useSession();
  // The same change sent again after a lost answer keeps its id, so the server books it once.
  const change = useRef({ what: '', id: '' });
  const load = useLoad<Profile>(`/api/platform/users/${id}`, { everyMs: 30_000 });
  const { busy, guard, ask, toast } = useSteps(load.reload);
  const [open, setOpen] = useState<Open>(null);
  const [temp, setTemp] = useState<string | null>(null);
  const [activity, setActivity] = useState(false);
  const d = load.data;
  const u = d?.user;
  const who = u ? u.name || u.email || u.phone || 'this person' : '';
  const paused = !!u && isPaused(u, d.riderProfile?.pausedAt);
  const look = u && personLook(u, paused);
  const self = me?.id === id;
  // The server refuses these on the own account and on a deleted one.
  const fixed = !!busy || self || !!u?.deletedAt;
  const admin = (json: object) => api<{ tempPassword?: string }>(`/api/platform/users/${id}/admin`, { json, timeoutMs: 60_000 });

  const stop = (pause: boolean, reason: string) => api<{ heldOrders?: number }>(`/api/platform/users/${id}`, { method: 'PATCH', json: { suspended: true, suspendReason: reason || undefined, pause }, timeoutMs: 60_000 }).then((r) => {
    toast(pause ? 'Rider paused. The rider got a message with the reason.' : 'Account suspended. Signed out everywhere.');
    if (r?.heldOrders) void ask({ title: 'This rider still has an order on the way', body: 'Open the live map and choose another rider.', yes: 'Open the live map', no: 'Later' }).then((x) => { if (x !== null) router.navigate('/p/live'); });
  });
  const suspend = (pause: boolean, reason: string) => guard('stop', {
    title: pause ? `Pause ${who}?` : `Suspend ${who}?`, yes: pause ? 'Pause the rider' : 'Suspend', danger: true,
    body: pause ? 'The rider goes offline and gets no orders. They can still sign in, see pay, ask for a withdrawal and write to support. They get a message with your reason.' : 'This blocks every sign-in and signs the person out of every phone and computer now. You can undo it later.',
  }, () => stop(pause, reason));
  const reinstate = () => guard('stop', { title: `Give ${who} access again?`, body: paused ? 'The rider can go on duty and get orders again.' : 'They can sign in again.', yes: 'Give access again' }, async () => {
    await api(`/api/platform/users/${id}`, { method: 'PATCH', json: { suspended: false } });
    toast('The account works again');
  });
  const reset = (password?: string) => guard('password', {
    title: password ? `Set this password for ${who}?` : `Make a temporary password for ${who}?`, yes: password ? 'Set the password' : 'Make the password', danger: true,
    body: 'They are signed out everywhere and must choose a new password at their next sign-in.',
  }, async () => {
    const r = await admin({ action: 'reset_password', ...(password ? { password } : {}) });
    if (r.tempPassword) setTemp(r.tempPassword); else toast('Password set. They must change it at the next sign-in.');
  });
  const simple = (action: 'reset_totp' | 'unlock' | 'sign_out', title: string, body: string, yes: string, done: string) =>
    guard(action, { title, body, yes, danger: action !== 'unlock' }, async () => { await admin({ action }); toast(done); });

  return (
    <Screen title={who || 'Person'} sub={u ? roleLabel(u.role) : undefined} back load={load}>
      {d && u && look && (
        <>
          <Wrap>
            <RoleBadge role={u.role} />
            <Badge text={look.label} tone={look.tone} icon={look.label === 'Active' ? 'checkmark-circle' : 'ban'} />
            {self && <Badge text="This is you" tone="info" />}
          </Wrap>
          <Card>
            <Head>Contact</Head>
            <Txt v="small" color="muted">{`Joined ${day(u.createdAt)}`}</Txt>
            {u.phone ? <Txt v="strong" num translate="no" selectable>{u.phone}</Txt> : null}
            {u.email ? <Txt translate="no" selectable>{u.email}</Txt> : null}
            {!u.phone && !u.email && <Txt color="muted">No phone number and no email.</Txt>}
            <Wrap>
              {u.phone ? <Button small style={big} kind="soft" icon="call" title="Call" onPress={() => go(`tel:${u.phone}`)} /> : null}
              {u.email ? <Button small style={big} kind="soft" icon="mail" title="Write an email" onPress={() => go(`mailto:${u.email}`)} /> : null}
            </Wrap>
          </Card>

          {temp && <ShownOnce title="Temporary password" body="It is shown only now. Give it to the person in a safe way, for example by phone." value={temp} onDone={() => setTemp(null)} />}

          <Card tone={u.suspendedAt ? (paused ? 'warning' : 'danger') : undefined}>
            <Head>Access</Head>
            {u.suspendedAt ? (
              <>
                <Txt v="strong">{paused ? `Paused since ${dayClock(u.suspendedAt)}` : `Suspended since ${dayClock(u.suspendedAt)}`}</Txt>
                {u.suspendedReason ? <Txt translate="no">{u.suspendedReason}</Txt> : null}
                <Txt v="small">{paused ? 'No orders. The rider can still sign in, see pay, ask for a withdrawal and write to support.' : 'Sign-in is blocked, and every session was ended.'}</Txt>
                <Button kind="success" icon="checkmark" title="Give access again" busy={busy === 'stop'} disabled={fixed} onPress={() => void reinstate()} />
                {paused && <Button kind="outline" icon="ban" title="Block sign-in too" disabled={fixed} onPress={() => void suspend(false, u.suspendedReason ?? '')} />}
              </>
            ) : (
              <>
                <Txt color="muted">This account may sign in.</Txt>
                <Button kind="outline" icon={u.role === 'RIDER' ? 'pause' : 'ban'} title={u.role === 'RIDER' ? 'Pause the rider' : 'Suspend the account'} busy={busy === 'stop'} disabled={fixed} onPress={() => setOpen('stop')} />
              </>
            )}
          </Card>

          <Card>
            <Head>Sign-in and recovery</Head>
            {self && <Txt v="small" color="muted">Change your own password and sign-in under Account.</Txt>}
            {u.mustChangePassword && <Badge text="Must choose a new password at the next sign-in" tone="warning" icon="key" />}
            {(u.role === 'CUSTOMER' || u.role === 'RIDER') && <Txt v="small" color="muted">This role signs in with a code on the phone. A password matters only if they also sign in with an email.</Txt>}
            <Button kind="soft" icon="key" title="Make a temporary password" busy={busy === 'password'} disabled={fixed} onPress={() => void reset()} />
            <Button kind="outline" icon="create" title="Set a password" disabled={fixed} onPress={() => setOpen('password')} />
            {TOTP_ROLES.includes(u.role) && (
              <>
                <Txt v="small" color="muted">{u.totpEnrolled ? 'The authenticator app is set up. If the phone is lost, reset it here.' : 'The authenticator app is not set up yet. They do it at their next sign-in.'}</Txt>
                <Button kind="outline" icon="phone-portrait" title="Reset the authenticator" busy={busy === 'reset_totp'} disabled={fixed || !u.totpEnrolled}
                  onPress={() => void simple('reset_totp', `Reset the authenticator of ${who}?`, 'They are signed out and scan a new code at their next sign-in.', 'Reset it', 'Reset. They set it up again at the next sign-in.')} />
              </>
            )}
            <Button kind="outline" icon="lock-open" title="Unlock sign-in" busy={busy === 'unlock'} disabled={!!busy || !!u.deletedAt}
              onPress={() => void simple('unlock', `Unlock the sign-in of ${who}?`, 'This clears the lock after wrong passwords and wrong codes. The lock also ends by itself after some time.', 'Unlock', 'The lock is cleared')} />
            <Button kind="outline" icon="log-out" title="Sign out everywhere" busy={busy === 'sign_out'} disabled={fixed}
              onPress={() => void simple('sign_out', `Sign ${who} out everywhere?`, 'Every phone and computer is signed out now.', 'Sign out', 'Signed out everywhere')} />
            <Button kind="outline" icon="swap-horizontal" title="Change the role" busy={busy === 'role'} disabled={fixed} onPress={() => setOpen('role')} />
            <Button kind="plain" icon={activity ? 'chevron-up' : 'time'} title={activity ? 'Hide the activity' : 'Sign-ins and changes'} onPress={() => setActivity(!activity)} />
          </Card>
          {activity && <ActivityCards id={id} />}

          {u.role === 'CUSTOMER' && (
            <>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
                <StatTile label="Spent in total" value={money(d.lifetime.gmv)} icon="cash" tone="success" />
                <StatTile label="Orders" value={d.lifetime.orderCount.toLocaleString('en-IN')} sub={d.lifetime.orderCount > 0 ? `${money(Math.round(d.lifetime.gmv / d.lifetime.orderCount))} on average` : undefined} icon="receipt" tone="primary" />
              </View>
              <Card>
                <Head>Wallet and points</Head>
                <Fact label="Wallet">{money(d.wallet?.balance)}</Fact>
                <Fact label="Points">{String(d.loyalty?.pointsBalance ?? 0)}</Fact>
                <Fact label="Points earned in total">{String(d.loyalty?.lifetimeEarn ?? 0)}</Fact>
                <Button kind="outline" icon="wallet" title="Change the wallet" busy={busy === 'wallet'} disabled={!!busy} onPress={() => setOpen('wallet')} />
              </Card>
              {d.addresses.length > 0 && (
                <Card>
                  <Head>Addresses</Head>
                  {d.addresses.map((a) => <Row key={a.id} raw icon="location" title={a.label || a.line1} sub={`${a.line1}${a.line2 ? `, ${a.line2}` : ''}, ${a.city} ${a.postalCode}`} />)}
                </Card>
              )}
              {d.orders.length > 0 && (
                <Card>
                  <Head>Latest orders</Head>
                  {d.orders.slice(0, 10).map((o) => (
                    <View key={o.id}>
                      <Row raw title={`${o.code}, ${money(o.total)}`} sub={`${o.branch.restaurant.name}, ${dayClock(o.placedAt)}`} onPress={() => router.push(`/p/orders/${o.id}`)} />
                      <Badge text={o.status.replace(/_/g, ' ').toLowerCase().replace(/^./, (x) => x.toUpperCase())} tone={orderTone(o.status)} />
                    </View>
                  ))}
                </Card>
              )}
            </>
          )}
          {u.role === 'RIDER' && d.riderProfile && (
            <Card>
              <Head>Rider</Head>
              <Fact label="Status">{u.suspendedAt ? look.label : d.riderProfile.isOnline ? 'On duty' : 'Off duty'}</Fact>
              <Fact label="Vehicle" raw>{`${d.riderProfile.vehicleType} ${d.riderProfile.vehicleNumber ?? ''}`.trim()}</Fact>
              <Fact label="Deliveries">{d.riderProfile.totalDeliveries.toLocaleString('en-IN')}</Fact>
              <Fact label="Earnings">{money(d.riderProfile.totalEarnings)}</Fact>
              <Fact label="Rating">{d.riderProfile.rating == null ? 'New' : d.riderProfile.rating.toFixed(1)}</Fact>
              <Button kind="soft" icon="bicycle" title="Open the rider page" onPress={() => router.push(`/p/riders/${d.riderProfile!.id}`)} />
            </Card>
          )}
          {d.notifications.length > 0 && (
            <Card>
              <Head>Latest messages</Head>
              {d.notifications.slice(0, 8).map((n) => (
                <Row key={n.id} raw title={n.subject || n.template || n.channel} sub={dayClock(n.createdAt)} right={<Badge text={n.status === 'SENT' ? 'Sent' : n.status === 'FAILED' ? 'Failed' : n.status} tone={n.status === 'SENT' ? 'success' : n.status === 'FAILED' ? 'danger' : 'warning'} />} />
              ))}
            </Card>
          )}

          {open === 'stop' && <StopSheet rider={u.role === 'RIDER'} onClose={() => setOpen(null)} send={(pause, reason) => { setOpen(null); void suspend(pause, reason); }} />}
          {open === 'password' && <PasswordSheet onClose={() => setOpen(null)} send={(password) => { setOpen(null); void reset(password); }} />}
          {open === 'role' && <RoleSheet now={u.role} onClose={() => setOpen(null)} send={(role) => {
            setOpen(null);
            void guard('role', { title: `Make ${who} ${roleLabel(role)}?`, body: `The role is ${roleLabel(u.role)} now. They are signed out everywhere.${role === 'SUPER_ADMIN' ? ' A super admin has full control of every restaurant, person and setting.' : ''}`, yes: 'Change the role', danger: true },
              async () => { await admin({ action: 'set_role', role }); toast('The role is changed'); });
          }} />}
          {open === 'wallet' && <WalletSheet balance={Number(d.wallet?.balance ?? 0)} onClose={() => setOpen(null)} send={(delta, note) => {
            setOpen(null);
            const sum = money(Math.abs(delta)), what = `${delta} ${note}`;
            if (change.current.what !== what) change.current = { what, id: newId() };
            void guard('wallet', { title: delta > 0 ? `Add ${sum} to the wallet of ${who}?` : `Take ${sum} from the wallet of ${who}?`, body: `The wallet holds ${money(d.wallet?.balance)} now.`, yes: delta > 0 ? `Add ${sum}` : `Take ${sum}`, danger: delta < 0 }, async () => {
              await api(`/api/platform/users/${id}`, { method: 'PATCH', json: { walletDelta: delta, walletNote: note || (delta > 0 ? 'Admin credit' : 'Admin debit'), requestId: change.current.id }, timeoutMs: 60_000 });
              change.current = { what: '', id: '' };
              toast(delta > 0 ? `${sum} added` : `${sum} taken`);
            });
          }} />}
        </>
      )}
    </Screen>
  );
}

function StopSheet({ rider, onClose, send }: { rider: boolean; onClose: () => void; send: (pause: boolean, reason: string) => void }) {
  const [reason, setReason] = useState('');
  const [lock, setLock] = useState(false);
  return (
    <Sheet open onClose={onClose} title={rider ? 'Pause the rider' : 'Suspend the account'}>
      <Field label={rider ? 'Reason (the rider reads it)' : 'Reason (kept in the audit log)'} value={reason} onChangeText={setReason} maxLength={300} multiline autoFocus />
      {rider && <Tick title="Security problem: block sign-in too" on={lock} onPress={() => setLock(!lock)} />}
      <Button kind="danger" title="Continue" disabled={rider && !reason.trim()} onPress={() => send(rider && !lock, reason.trim())} />
    </Sheet>
  );
}
function PasswordSheet({ onClose, send }: { onClose: () => void; send: (password: string) => void }) {
  const [password, setPassword] = useState('');
  return (
    <Sheet open onClose={onClose} title="Set a password">
      <PasswordField label="New password" value={password} onChange={setPassword} />
      <Button title="Continue" disabled={password.length < MIN_PASSWORD} onPress={() => send(password)} />
    </Sheet>
  );
}
function RoleSheet({ now, onClose, send }: { now: string; onClose: () => void; send: (role: string) => void }) {
  const [role, setRole] = useState(now);
  return (
    <Sheet open onClose={onClose} title="Change the role">
      <Pick label="Role" value={role} onChange={setRole} options={Object.entries(ROLE).map(([id, r]) => ({ id, label: r.label }))} />
      <Txt v="small" color="muted">A restaurant admin or kitchen account also needs to be in the team of a restaurant.</Txt>
      <Button title="Continue" disabled={role === now} onPress={() => send(role)} />
    </Sheet>
  );
}
function WalletSheet({ balance, onClose, send }: { balance: number; onClose: () => void; send: (delta: number, note: string) => void }) {
  const [way, setWay] = useState<'add' | 'take'>('add');
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const max = way === 'add' ? MAX_WALLET : Math.min(MAX_WALLET, balance);
  const amount = readAmount(text, max);
  return (
    <Sheet open onClose={onClose} title="Change the wallet">
      <Txt color="muted">{`The wallet holds ${money(balance)}.`}</Txt>
      <Segments label="What to do" value={way} onChange={setWay} options={[{ id: 'add', label: 'Add money', tone: 'success' }, { id: 'take', label: 'Take money', tone: 'danger' }]} />
      <Field label="Amount in rupees" value={text} onChangeText={setText} keyboardType="decimal-pad" maxLength={9} error={text && amount === null ? `Type an amount up to ${money(max)}` : null} />
      <Field label="Reason (kept in the record)" value={note} onChangeText={setNote} maxLength={300} />
      <Button title="Continue" disabled={amount === null} onPress={() => send(way === 'add' ? amount! : -amount!, note.trim())} />
    </Sheet>
  );
}

function ActivityCards({ id }: { id: string }) {
  const load = useLoad<Activity>(`/api/platform/users/${id}/activity`, { everyMs: 30_000 });
  const a = load.data;
  if (!a) return <Card><Txt color="muted">{load.error ? load.error.message : 'Loading'}</Txt>{load.error && <Button kind="outline" title="Try again" onPress={load.refresh} busy={load.refreshing} />}</Card>;
  return (
    <>
      <Card>
        <Head>Sign-ins</Head>
        {a.sessions.length === 0 && <Txt color="muted">None recorded.</Txt>}
        {a.sessions.map((s) => (
          <View key={s.id} style={{ gap: 2, paddingVertical: space.sm }}>
            <Txt v="strong">{dayClock(s.createdAt)}</Txt>
            <Txt v="small" color="muted" translate="no">{s.ipAddress ?? '—'}</Txt>
            <Txt v="small" color="muted" translate="no" numberOfLines={2}>{s.userAgent ?? '—'}</Txt>
            {s.revokedAt ? <Txt v="small" color="muted">{`Ended: ${s.revokedReason ?? 'revoked'}`}</Txt> : <Badge text="Active" tone="success" icon="checkmark-circle" />}
          </View>
        ))}
      </Card>
      <Card>
        <Head>Changes</Head>
        {a.events.length === 0 && <Txt color="muted">None recorded.</Txt>}
        {a.events.map((e) => (
          <View key={e.id} style={{ gap: 2, paddingVertical: space.sm }}>
            <Txt v="strong" translate="no">{e.action}</Txt>
            <Txt v="small" color="muted">{dayClock(e.createdAt)}</Txt>
            {e.actorId && e.actorId !== id ? <Txt v="small" color="muted">{`By ${roleLabel(e.actorRole ?? 'user')} ${e.actorId.slice(0, 8)}`}</Txt> : null}
            {e.after?.reason ? <Txt v="small" translate="no">{e.after.reason}</Txt> : null}
          </View>
        ))}
      </Card>
    </>
  );
}
