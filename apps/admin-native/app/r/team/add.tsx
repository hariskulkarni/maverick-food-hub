import { useState } from 'react';
import { Share, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, Field, Screen, Txt, useFeedback } from '@/components/ui';
import { Note, Pick, Segments } from '@/components/menu/parts';
import { useEdit, useSave } from '@/components/settings/form';
import { ROLES, type Team } from '@/components/settings/team';
import { api } from '@/lib/api';
import { confirmOwner, useSecret } from '@/lib/app-lock';
import { useOwn } from '@/lib/settings';
import { space, useTheme } from '@/lib/theme';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function AddPerson() {
  const load = useOwn<Team>('/api/app/admin/team');
  const { c } = useTheme();
  const { ask, toast } = useFeedback();
  const active = load.data?.branches.filter((b) => b.isActive) ?? [];
  const { v, dirty, set, reset } = useEdit(load.data && { name: '', email: '', role: 'KITCHEN' as 'KITCHEN' | 'ADMIN', branchId: active[0]?.id ?? '' });
  // Only here, and only until the screen closes: the server shows a password once and keeps none.
  const [login, setLogin] = useState<{ name: string; email: string; password: string } | null>(null);
  const { busy, errors, save } = useSave(dirty || !!login);
  useSecret('new-login', !!login);
  const role = ROLES.find((r) => r.id === v?.role);
  const badEmail = v?.email.includes('@') && !EMAIL.test(v.email.trim()) ? 'This email is not complete.' : null;

  async function go() {
    if (!v || !role) return;
    const title = `Give ${v.name.trim()} access?`;
    const no = await confirmOwner(title);
    if (no !== null) { if (no) toast(no, 'danger'); return; }
    const where = role.id === 'KITCHEN' && active.length > 1 ? ` at ${active.find((b) => b.id === v.branchId)?.name}` : '';
    if ((await ask({ title, body: `${v.email.trim()} can then sign in to ${load.data!.name} as ${role.id === 'ADMIN' ? 'a manager' : 'kitchen staff'}${where}.`, yes: 'Give access' })) === null) return;
    await save(async () => {
      const r = await api<{ staff: { name: string; email: string }; tempPassword: string }>('/api/admin/onboarding/staff', { json: { name: v.name, email: v.email, role: v.role, ...(v.role === 'KITCHEN' && v.branchId ? { branchId: v.branchId } : {}) } });
      setLogin({ name: r.staff.name, email: r.staff.email, password: r.tempPassword });
      reset();
    }, 'Login made', 'stay');
  }
  const details = login && `Sign in: ${load.data?.signInUrl}\nEmail: ${login.email}\nTemporary password: ${login.password}`;

  if (login) {
    return (
      <Screen title="New login" back footer={<Button title="Done" onPress={() => setLogin(null)} />}>
        <Note tone="info">{`The login of ${login.name} is shown only once. Share it now, in person or in a direct message.`}</Note>
        <Card>
          <Txt v="small" color="muted">Sign in at</Txt><Txt translate="no" selectable>{load.data?.signInUrl}</Txt>
          <Txt v="small" color="muted">Email</Txt><Txt translate="no" selectable>{login.email}</Txt>
          <Txt v="small" color="muted">Temporary password</Txt><Txt v="title" translate="no" selectable>{login.password}</Txt>
        </Card>
        <Button kind="soft" icon="share-outline" title="Share the login" onPress={() => { void Share.share({ message: details! }).catch(() => {}); }} />
        <Button kind="outline" icon="copy-outline" title="Copy the login" onPress={() => { void Clipboard.setStringAsync(details!).then(() => toast('Copied')); }} />
        <Txt v="small" color="muted">They choose two-step verification when they sign in for the first time.</Txt>
      </Screen>
    );
  }
  return (
    <Screen title="Add a person" back load={load} footer={<Button title="Give access" busy={busy} disabled={!v || v.name.trim().length < 2 || !EMAIL.test(v.email.trim())} onPress={() => void go()} />}>
      {v && role && (
        <>
          <Segments label="What they do" value={v.role} options={ROLES.map((r) => ({ id: r.id, label: r.title }))} onChange={(r) => set({ role: r })} />
          <Card>
            {role.can.map((t) => <Line key={t} icon="checkmark-circle" color={c.success} text={t} said="Can" />)}
            {role.cannot.map((t) => <Line key={t} icon="close-circle-outline" color={c.muted} text={t} said="Cannot" />)}
          </Card>
          <Field label="Name" value={v.name} maxLength={120} error={errors.name} onChangeText={(name) => set({ name })} />
          <Field label="Email, used to sign in" value={v.email} maxLength={160} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} error={badEmail ?? errors.email} onChangeText={(email) => set({ email })} />
          {v.role === 'KITCHEN' && active.length > 1 && <Pick label="Kitchen at branch" value={v.branchId} options={active.map((b) => ({ id: b.id, label: b.name, raw: true }))} onChange={(branchId) => set({ branchId })} />}
        </>
      )}
    </Screen>
  );
}

const Line = ({ icon, color, text, said }: { icon: 'checkmark-circle' | 'close-circle-outline'; color: string; text: string; said: string }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
    <Ionicons name={icon} size={20} color={color} accessibilityLabel={said} /><Txt style={{ flex: 1 }}>{text}</Txt>
  </View>
);
