import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRun } from '@/components/fleet/parts';
import { Segments } from '@/components/menu/parts';
import { useQuickActions } from '@/components/shell';
import { Badge, Button, Card, Empty, Field, Row, Screen, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { dayClock } from '@/lib/format';
import { useSession } from '@/lib/session';
import { label } from '@/lib/support';
import { useDraft } from '@/lib/support-drafts';
import { PRIORITIES, TONE, type Ticket, type Tickets } from '@/lib/support-tickets';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

export default function SupportTicket() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { me } = useSession();
  const load = useLoad<Tickets>('/api/app/admin/support/tickets', { everyMs: 30_000, on: 'support' });
  const t = load.data?.tickets.find((x) => x.id === id);
  const { busy, run } = useRun();
  const [notes, setNotes, clear] = useDraft(`ticket/${id}`, t?.resolution ?? '');
  const canWrite = !!me?.can.includes('ops:write');
  useQuickActions(null);

  const change = (key: string, json: Partial<Pick<Ticket, 'status' | 'priority' | 'resolution'>>, said: string) => run(key, async () => {
    const r = await api<{ ticket: Partial<Ticket> }>(`/api/platform/support/${id}`, { method: 'PATCH', json });
    load.mutate((d) => ({ ...d, tickets: d.tickets.map((x) => (x.id === id ? { ...x, status: r.ticket.status ?? x.status, priority: r.ticket.priority ?? x.priority, resolution: r.ticket.resolution ?? x.resolution } : x)) }));
    void load.reload();
    return said;
  });
  const saveNotes = async () => { if (await change('notes', { resolution: notes }, 'Notes saved')) clear(); };

  return (
    <Screen title="Ticket" sub={t ? label(t.type) : undefined} back load={load}>
      {load.data && !t && <Empty icon="help-buoy-outline" title="This ticket is not in the list" body="The list holds the newest tickets." />}
      {t && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Badge text={label(t.status)} tone={TONE[t.status]} />
            <Badge text={label(t.priority)} tone={t.priority === 'HIGH' || t.priority === 'URGENT' ? 'danger' : 'neutral'} icon="flag" />
          </View>
          <Card>
            <Txt translate="no" selectable>{t.message}</Txt>
            <Txt v="small" color="muted">{`Opened ${dayClock(t.createdAt)}`}</Txt>
            <Txt v="small" color="muted" translate="no" selectable>{t.id}</Txt>
          </Card>
          {t.orderId && (
            <Card>
              <Txt v="heading">{`Order ${t.orderCode ?? ''}`}</Txt>
              <Row icon="receipt-outline" title="Open the order" onPress={() => router.push(`/p/orders/${t.orderId}`)} />
              {me?.role === 'SUPER_ADMIN' && <Row icon="cash-outline" title="Refund or credit" sub="On the refund screen of the order" onPress={() => router.push(`/p/orders/${t.orderId}/refund`)} />}
            </Card>
          )}
          {canWrite ? (
            <>
              <Card>
                <Txt v="heading">Status</Txt>
                {t.status !== 'IN_PROGRESS' && <Button kind="outline" icon="play-outline" title={t.status === 'OPEN' ? 'Start' : 'Reopen'} busy={busy === 'IN_PROGRESS'} disabled={!!busy} onPress={() => void change('IN_PROGRESS', { status: 'IN_PROGRESS' }, 'In progress')} />}
                {t.status !== 'RESOLVED' && <Button kind="success" icon="checkmark" title="Resolve" busy={busy === 'RESOLVED'} disabled={!!busy} onPress={() => void change('RESOLVED', { status: 'RESOLVED' }, 'Resolved')} />}
                {t.status !== 'CLOSED' && <Button kind="plain" icon="close" title="Close" busy={busy === 'CLOSED'} disabled={!!busy} onPress={() => void change('CLOSED', { status: 'CLOSED' }, 'Closed')} />}
              </Card>
              <Card><Segments label="Priority" value={t.priority} options={PRIORITIES.map((p) => ({ id: p, label: label(p) }))} onChange={(p) => { if (!busy && p !== t.priority) void change('priority', { priority: p }, 'Priority changed'); }} /></Card>
              <Card>
                <Field label="What was done?" value={notes} onChangeText={setNotes} multiline maxLength={2000} style={{ minHeight: 110, textAlignVertical: 'top' }} />
                <Button kind="soft" title="Save notes" busy={busy === 'notes'} disabled={!!busy || notes === (t.resolution ?? '')} onPress={() => void saveNotes()} />
              </Card>
            </>
          ) : t.resolution ? <Card><Txt v="heading">What was done</Txt><Txt translate="no">{t.resolution}</Txt></Card> : null}
        </>
      )}
    </Screen>
  );
}
