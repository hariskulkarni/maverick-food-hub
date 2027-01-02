import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Segments } from '@/components/menu/parts';
import { confirmIdentity } from '@/components/platform/hooks';
import { call } from '@/components/riders/parts';
import { Chat } from '@/components/support/chat';
import { Badge, Button, IconButton, Row, Sheet, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { saidBy } from '@/lib/menu';
import { useSession } from '@/lib/session';
import { label } from '@/lib/support';
import { DELETION_SUBJECT, RIDER_STATUSES, TONE, type RiderStatus } from '@/lib/support-tickets';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Ticket { id: string; riderId: string; subject: string; category: string; status: RiderStatus; messages: { id: string; fromRider: boolean; authorName: string | null; body: string; createdAt: string }[]; rider: { name: string | null; phone: string | null } }

export default function RiderTicket() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { me } = useSession();
  const { ask, toast } = useFeedback();
  const path = `/api/platform/rider-support/${id}`;
  const load = useLoad<{ ticket: Ticket }>(path, { everyMs: 10_000, on: 'support' });
  const t = load.data?.ticket;
  const canWrite = !!me?.can.includes('riders:write');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const who = t?.rider.name ?? t?.rider.phone ?? 'Rider';
  const wantsDeletion = t?.subject === DELETION_SUBJECT && me?.role === 'SUPER_ADMIN';

  async function setStatus(status: RiderStatus) {
    if (busy || status === t?.status) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ ticket: Ticket }>(path, { method: 'PATCH', json: { status } });
      load.mutate(() => r);
      setOpen(false);
      toast('Status changed');
    } catch (e) { setError(saidBy(e)); } finally { setBusy(false); }
  }
  async function deleteAccount() {
    if (!t || busy) return;
    setOpen(false);
    const no = await confirmIdentity('Delete a rider account');
    if (no !== null) { if (no) toast(no, 'danger'); return; }
    const yes = await ask({ title: `Delete the account of ${who}?`, body: 'The documents and contact details of this rider are deleted for good. Pay out anything the rider is owed first. This cannot be undone.', yes: 'Delete account and documents', danger: true });
    if (yes === null) return;
    setBusy(true);
    try {
      const r = await api<{ filesLeft: number; openCases: number }>(`/api/platform/riders/${t.riderId}/delete-account`, { method: 'POST', timeoutMs: 60_000 });
      if (r.filesLeft > 0) toast(`Account deleted, but ${r.filesLeft} document files could not be removed. Run it again.`, 'danger');
      else if (r.openCases > 0) toast('Account deleted. Open tickets, incidents and SOS alerts still hold the name and phone number. Close them, then run this again.', 'info');
      else toast('Account and documents deleted. Now close the ticket.');
    } catch (e) { toast(saidBy(e), 'danger'); }
    await load.reload();
    setBusy(false);
  }

  return (
    <>
      <Chat title={who} sub={t?.subject} load={load} draft={path} placeholder="Reply to the rider"
        right={<IconButton icon="options-outline" label="Status and rider" onPress={() => { setError(null); setOpen(true); }} />}
        top={t ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.sm }}><Badge text={label(t.status)} tone={TONE[t.status]} /><Badge text={label(t.category)} /></View> : undefined}
        messages={(t?.messages ?? []).map((m) => ({ id: m.id, mine: !m.fromRider, author: m.fromRider ? null : m.authorName, body: m.body, at: m.createdAt }))}
        send={async (body) => { const r = await api<{ ticket: Ticket }>(path, { json: { body } }); load.mutate(() => r); }}
        readOnly={canWrite ? undefined : 'Your account can read these messages, not write.'} empty="The rider has not written anything yet." />
      <Sheet open={open} onClose={() => setOpen(false)} title="Status and rider">
        {t && (
          <>
            {canWrite && <Segments label="Status" value={t.status} options={RIDER_STATUSES.map((s) => ({ id: s, label: label(s) }))} onChange={(s) => void setStatus(s)} />}
            {error ? <Txt v="small" color="danger" accessibilityLiveRegion="polite">{error}</Txt> : null}
            {t.rider.phone ? <Row icon="call-outline" title="Call the rider" sub={t.rider.phone} onPress={() => call(t.rider.phone!)} /> : null}
            <Row icon="bicycle-outline" title="Open the rider" onPress={() => { setOpen(false); router.push(`/p/riders/${t.riderId}`); }} />
            {wantsDeletion && (
              <>
                <Txt v="heading">Account deletion</Txt>
                <Txt v="small" color="muted">Refused while the rider has an active delivery, cash not handed in, or a failed delivery without a decision on the pay. Delivery and payout records stay.</Txt>
                <Txt v="small" color="muted">The name, phone number and UPI ID are also taken out of closed tickets, incidents, SOS alerts, messages and referrals.</Txt>
                <Button kind="danger" icon="trash-outline" title="Delete account and documents" busy={busy} onPress={() => void deleteAccount()} />
              </>
            )}
          </>
        )}
      </Sheet>
    </>
  );
}
