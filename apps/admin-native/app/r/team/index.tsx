import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Badge, Button, Card, Row, Screen, Sheet, Txt, useFeedback } from '@/components/ui';
import { roleName, type Member, type Team } from '@/components/settings/team';
import { api, ApiError } from '@/lib/api';
import { confirmOwner } from '@/lib/app-lock';
import { saidBy } from '@/lib/menu';
import { useOwn } from '@/lib/settings';
import { space } from '@/lib/theme';

export default function TeamScreen() {
  const load = useOwn<Team>('/api/app/admin/team');
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const [who, setWho] = useState<Member | null>(null);
  const [busy, setBusy] = useState(false);
  const nameOf = (m: Member) => m.name || m.email || '';

  /** The owner of the phone proves it, sees whose access it is, and then the server checks who may do it. */
  async function change(m: Member, question: Parameters<typeof ask>[0], work: () => Promise<unknown>, said: string) {
    setWho(null);
    const no = await confirmOwner(question.title);
    if (no !== null) { if (no) toast(no, 'danger'); return; }
    if ((await ask(question)) === null) return;
    setBusy(true);
    try { await work(); toast(said); } catch (e) {
      toast(e instanceof ApiError && e.status > 0 && e.status < 500 ? saidBy(e) : 'We could not confirm this. It may have worked. Look at what is shown now before you try again.', 'danger');
    } finally { await load.reload(); setBusy(false); }
  }
  const setRole = (m: Member, role: 'ADMIN' | 'KITCHEN') => change(m, {
    title: role === 'ADMIN' ? `Make ${nameOf(m)} a manager?` : `Make ${nameOf(m)} kitchen staff?`,
    body: `${role === 'ADMIN' ? 'A manager can change the menu, prices and settings, and sees reports and payouts.' : 'Kitchen staff can only work on orders and mark dishes sold out.'} They are signed out and must sign in again.`,
    yes: role === 'ADMIN' ? 'Make manager' : 'Make kitchen staff', danger: role === 'ADMIN',
  }, () => api(`/api/admin/onboarding/staff/${m.id}`, { method: 'PATCH', json: { role } }), 'Role changed');
  const remove = (m: Member) => change(m, {
    title: `Remove ${nameOf(m)} from the team?`, body: `They are signed out now and can no longer open ${load.data?.name ?? 'this restaurant'}.`, yes: 'Remove access', no: 'Keep access', danger: true,
  }, () => api(`/api/admin/onboarding/staff/${m.id}`, { method: 'DELETE' }), 'Access removed');

  return (
    <Screen title="Team" back load={load} footer={<Button icon="person-add-outline" title="Add a person" onPress={() => router.push('/r/team/add' as never)} />}>
      <Txt color="muted">Everyone who can sign in to this restaurant. Give each person their own login.</Txt>
      <Card>
        {load.data?.staff.map((m) => (
          <Row key={m.id} raw icon={m.isOwner ? 'ribbon-outline' : m.role === 'ADMIN' ? 'briefcase-outline' : 'restaurant-outline'} title={nameOf(m)} sub={m.name ? m.email ?? undefined : undefined}
            right={<View style={{ gap: space.xs, alignItems: 'flex-end' }}><Badge text={m.isOwner ? 'Owner' : roleName(m.role)} tone={m.role === 'ADMIN' ? 'primary' : 'neutral'} />{m.suspended && <Badge text="Suspended" tone="warning" />}</View>}
            onPress={m.isOwner || busy ? undefined : () => setWho(m)} />
        ))}
      </Card>
      <Row icon="bicycle-outline" title="Riders" sub="Riders have their own list and their own app" onPress={() => router.push('/r/riders/mine' as never)} />
      <Sheet open={!!who} onClose={() => setWho(null)} title={who ? nameOf(who) : ''}>
        {who && (
          <>
            <Txt color="muted">{who.role === 'ADMIN' ? 'Manager. Only the owner can change or remove a manager.' : 'Kitchen staff'}</Txt>
            <Button kind="soft" icon="swap-horizontal" title={who.role === 'ADMIN' ? 'Make kitchen staff' : 'Make manager'} onPress={() => void setRole(who, who.role === 'ADMIN' ? 'KITCHEN' : 'ADMIN')} />
            <Button kind="danger" icon="person-remove-outline" title="Remove access" onPress={() => void remove(who)} />
          </>
        )}
      </Sheet>
    </Screen>
  );
}
