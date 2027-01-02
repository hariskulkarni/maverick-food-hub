import { useState } from 'react';
import { View } from 'react-native';
import { Pick } from '@/components/menu/parts';
import { big, PasswordField, RoleBadge, useSteps, Wrap } from '@/components/people/parts';
import { isEmail, MIN_PASSWORD, roleLabel } from '@/components/people/rules';
import { useQuickActions } from '@/components/shell';
import { Badge, Button, Card, Chips, Empty, Field, Screen, Sheet, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Member { id: string; name: string | null; email: string | null; role: string; suspendedAt: string | null; suspendedReason: string | null; capabilities: string[]; editable: boolean }
interface Team { users: Member[]; assignableRoles: { role: string; capabilities: string[] }[] }
type Form = { kind: 'member' | 'super'; name: string; email: string; password: string; role: string };
const PATH = '/api/platform/iam/users';

export default function TeamPage() {
  const load = useLoad<Team>(PATH);
  const { busy, guard, toast } = useSteps(load.reload);
  const [filter, setFilter] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [changing, setChanging] = useState<Member | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const d = load.data;
  const roles = d?.assignableRoles ?? [];
  const users = d?.users ?? [];
  const list = users.filter((u) => !filter || u.role === filter);
  const start = (kind: Form['kind']) => setForm({ kind, name: '', email: '', password: '', role: roles[0]?.role ?? '' });
  useQuickActions(null);

  const create = async (f: Form) => {
    setForm(null); // The password leaves the screen with the form, whatever the server says.
    const name = f.name.trim();
    const email = f.email.trim();
    const top = f.kind === 'super';
    await guard('create', {
      title: top ? `Make ${name} a super admin?` : `Add ${name} as ${roleLabel(f.role)}?`, danger: top, yes: top ? 'Yes, create the super admin' : 'Add to the team',
      body: top ? `${email} gets full control of every restaurant, person and setting. This is the highest access on the platform. They set up the authenticator app at their first sign-in.` : `They sign in with ${email} and the password you typed.`,
    }, async () => {
      await api(top ? '/api/platform/iam/super-admins' : PATH, { json: { name, email, password: f.password, ...(top ? {} : { role: f.role }) }, timeoutMs: 60_000 });
      toast(top ? 'The super admin is created' : 'Added to the team');
    });
  };
  const change = (u: Member, json: { role?: string; suspended?: boolean }, title: string, body: string, yes: string, done: string, danger = true) =>
    guard(u.id, { title, body, yes, danger }, async () => { await api(`${PATH}/${u.id}`, { method: 'PATCH', json }); toast(done); });

  return (
    <Screen title="Platform team" sub="Who works for Flavrly, and what they may do" back load={load}
      top={<Chips<string> value={filter} onChange={setFilter} items={[{ id: '', label: 'All', count: d && users.length }, ...['SUPER_ADMIN', ...roles.map((r) => r.role)].map((r) => ({ id: r, label: roleLabel(r), count: d && users.filter((u) => u.role === r).length }))]} />}
      footer={<Button icon="person-add" title="Add a team member" busy={busy === 'create'} disabled={!!busy || !roles.length} onPress={() => start('member')} />}>
      {list.length === 0 && <Empty icon="people-outline" title="Nobody with this role" />}
      {list.map((u) => {
        const name = u.name ?? u.email ?? '—';
        return (
          <Card key={u.id}>
            <Txt v="heading" translate="no">{name}</Txt>
            {u.email && u.email !== name ? <Txt v="small" color="muted" translate="no">{u.email}</Txt> : null}
            <Wrap><RoleBadge role={u.role} /><Badge text={u.suspendedAt ? 'Suspended' : 'Active'} tone={u.suspendedAt ? 'danger' : 'success'} icon={u.suspendedAt ? 'ban' : 'checkmark-circle'} />{!u.editable && <Badge text="Protected" icon="lock-closed" />}</Wrap>
            {u.suspendedReason ? <Txt v="small" translate="no">{u.suspendedReason}</Txt> : null}
            <Button kind="plain" style={big} small icon={shown === u.id ? 'chevron-up' : 'chevron-down'} title={`${u.capabilities.length} permissions`} onPress={() => setShown(shown === u.id ? null : u.id)} />
            {shown === u.id && <Permissions list={u.capabilities} />}
            {u.editable && (
              <Wrap>
                <Button small style={big} kind="outline" icon="swap-horizontal" title="Change the role" disabled={!!busy} onPress={() => setChanging(u)} />
                {u.suspendedAt
                  ? <Button small style={big} kind="success" icon="checkmark" title="Give access again" busy={busy === u.id} disabled={!!busy} onPress={() => void change(u, { suspended: false }, `Give ${name} access again?`, 'They can sign in again.', 'Give access again', 'The account works again', false)} />
                  : <Button small style={big} kind="outline" icon="ban" title="Suspend" busy={busy === u.id} disabled={!!busy} onPress={() => void change(u, { suspended: true }, `Suspend ${name}?`, 'They are signed out everywhere and cannot sign in.', 'Suspend', 'Suspended')} />}
              </Wrap>
            )}
          </Card>
        );
      })}
      <Card tone="danger">
        <Txt v="heading" accessibilityRole="header">Create a super admin</Txt>
        <Txt v="small">Full control of every restaurant, person and setting. Only for people you trust completely.</Txt>
        <Button kind="danger" icon="shield" title="New super admin" disabled={!!busy || !d} onPress={() => start('super')} />
      </Card>
      {form && <MemberSheet form={form} roles={roles} onChange={setForm} onClose={() => setForm(null)} send={() => void create(form)} />}
      {changing && <RoleSheet member={changing} roles={roles} onClose={() => setChanging(null)} send={(role) => {
        const u = changing;
        setChanging(null);
        void change(u, { role }, `Make ${u.name ?? u.email} ${roleLabel(role)}?`, `The role is ${roleLabel(u.role)} now. What they may do changes at once.`, 'Change the role', 'The role is changed');
      }} />}
    </Screen>
  );
}

const Permissions = ({ list }: { list: string[] }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>{list.map((c) => <Badge key={c} text={c} />)}</View>;

function MemberSheet({ form: f, roles, onChange, onClose, send }: { form: Form; roles: Team['assignableRoles']; onChange: (f: Form) => void; onClose: () => void; send: () => void }) {
  const ready = f.name.trim().length >= 2 && isEmail(f.email) && f.password.length >= MIN_PASSWORD && (f.kind === 'super' || !!f.role);
  return (
    <Sheet open onClose={onClose} title={f.kind === 'super' ? 'New super admin' : 'Add a team member'}>
      <Field label="Full name" value={f.name} onChangeText={(name) => onChange({ ...f, name })} maxLength={f.kind === 'super' ? 120 : 80} autoCapitalize="words" />
      <Field label="Email for signing in" value={f.email} onChangeText={(email) => onChange({ ...f, email })} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} maxLength={200} error={f.email && !isEmail(f.email) ? 'This is not an email address yet' : null} />
      <PasswordField label="First password" value={f.password} onChange={(password) => onChange({ ...f, password })} />
      {f.kind === 'member' && (
        <>
          <Pick label="Role" value={f.role} onChange={(role) => onChange({ ...f, role })} options={roles.map((r) => ({ id: r.role, label: roleLabel(r.role) }))} />
          <Permissions list={roles.find((r) => r.role === f.role)?.capabilities ?? []} />
        </>
      )}
      <Button kind={f.kind === 'super' ? 'danger' : 'primary'} title="Continue" disabled={!ready} onPress={send} />
    </Sheet>
  );
}
function RoleSheet({ member, roles, onClose, send }: { member: Member; roles: Team['assignableRoles']; onClose: () => void; send: (role: string) => void }) {
  const [role, setRole] = useState(member.role);
  return (
    <Sheet open onClose={onClose} title="Change the role">
      <Txt v="strong" translate="no">{member.name ?? member.email}</Txt>
      <Pick label="Role" value={role} onChange={setRole} options={roles.map((r) => ({ id: r.role, label: roleLabel(r.role) }))} />
      <Permissions list={roles.find((r) => r.role === role)?.capabilities ?? []} />
      <Button title="Continue" disabled={role === member.role} onPress={() => send(role)} />
    </Sheet>
  );
}
