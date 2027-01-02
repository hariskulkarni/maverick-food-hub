import { useState } from 'react';
import { Linking, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Stars } from '@/components/guests/parts';
import { RECOVERY, type Recovery, type RecoveryStatus } from '@/components/guests/recovery';
import { Note, Pick, Segments } from '@/components/menu/parts';
import { call } from '@/components/riders/parts';
import { Badge, Button, Card, Empty, Field, Row, Screen, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { dayClock } from '@/lib/format';
import { saidBy } from '@/lib/menu';
import { label, whatsapp } from '@/lib/support';
import { useDraft } from '@/lib/support-drafts';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

export default function RecoveryTicketScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { toast } = useFeedback();
  // The website has no route for one ticket.
  const load = useLoad<Recovery>('/api/admin/reviews/recovery', { everyMs: 30_000, on: 'support' });
  const x = load.data?.tickets.find((y) => y.id === id);
  const [notes, setNotes, clearNotes] = useDraft(`recovery-notes/${id}`, x?.notes ?? '');
  const [goodwill, setGoodwill, clearGoodwill] = useDraft(`recovery-goodwill/${id}`, x?.goodwillNote ?? '');
  const [busy, setBusy] = useState<string | null>(null);

  async function patch(what: string, json: object, said: string, then?: () => void) {
    setBusy(what);
    try { await api(`/api/admin/reviews/recovery/${id}`, { method: 'PATCH', json }); await load.reload(); then?.(); toast(said); } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(null); }
  }
  const o = x?.order;
  const phone = x?.customer.phone;
  return (
    <Screen title="Service recovery" back load={load}>
      {load.data && !x && <Empty icon="heart-outline" title="This ticket is gone" />}
      {x && (
        <>
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: space.sm }}><Stars n={x.rating} /><Badge {...RECOVERY[x.status]} /></View>
            {x.comment ? <Txt translate="no" selectable>{x.comment}</Txt> : <Txt color="muted">No text, only stars.</Txt>}
            <Txt v="small" color="muted">{dayClock(x.createdAt)}</Txt>
          </Card>
          <Card>
            {x.customer.name ? <Txt v="heading" translate="no">{x.customer.name}</Txt> : <Txt v="heading">Guest</Txt>}
            {phone ? (
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <Button icon="call" title="Call" style={{ flex: 1 }} onPress={() => call(phone)} />
                <Button kind="outline" icon="logo-whatsapp" title="WhatsApp" style={{ flex: 1 }} onPress={() => void Linking.openURL(whatsapp(phone)).catch(() => toast('WhatsApp did not open.', 'danger'))} />
              </View>
            ) : <Txt color="muted">No phone number shared</Txt>}
          </Card>
          {o && (
            <Card>
              <Row icon="receipt-outline" title={`Order ${o.code}`} sub={`Placed ${dayClock(o.placedAt)}`} onPress={() => router.push(`/r/orders/${o.id}`)} />
              <Txt translate="no">{o.items.map((i) => `${i.quantity} × ${i.name}`).join(', ')}</Txt>
              {o.deliveredAt && <Txt v="small" color="muted">{o.fulfillmentType === 'DELIVERY' ? `Delivered ${dayClock(o.deliveredAt)}` : `Handed over ${dayClock(o.deliveredAt)}`}</Txt>}
              {o.fulfillmentType === 'DELIVERY' && (o.minutesLate ? <Txt v="small" color="danger">{`${o.minutesLate} min later than promised`}</Txt> : o.estimatedDeliveryAt ? <Txt v="small" color="success">On time</Txt> : null)}
              {o.riderName ? <Txt v="small" color="muted">{`Rider: ${o.riderName}`}</Txt> : null}
              {o.issueTags.length > 0 && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{o.issueTags.map((g) => <Badge key={g} text={label(g)} tone="warning" />)}</View>}
            </Card>
          )}
          <Card>
            <Segments<RecoveryStatus> label="Status" value={x.status} options={(Object.keys(RECOVERY) as RecoveryStatus[]).map((s) => ({ id: s, label: RECOVERY[s].text }))} onChange={(status) => { if (status !== x.status && !busy) void patch('status', { status }, 'Status updated'); }} />
            <Pick label="Who takes care of it" value={x.assigneeUserId ?? 'none'} disabled={!!busy} options={[{ id: 'none', label: 'Nobody yet' }, ...(load.data?.staff ?? []).map((s) => ({ id: s.id, label: s.name, raw: true }))]} onChange={(who) => void patch('who', { assigneeUserId: who === 'none' ? null : who }, 'Saved')} />
          </Card>
          <Card>
            <Field label="Notes for your team" value={notes} onChangeText={setNotes} multiline maxLength={2000} placeholder="Called, apologised, kitchen informed" style={{ minHeight: 96, textAlignVertical: 'top' }} />
            <Button kind="outline" title="Save notes" busy={busy === 'notes'} disabled={!!busy || notes === (x.notes ?? '')} onPress={() => void patch('notes', { notes }, 'Notes saved', clearNotes)} />
          </Card>
          <Card>
            <Field label="Goodwill gesture" value={goodwill} onChangeText={setGoodwill} maxLength={500} placeholder="For example: a new biryani sent" hint="This only keeps a note. It sends no money." />
            <Button kind="outline" title="Save the gesture" busy={busy === 'goodwill'} disabled={!!busy || goodwill === (x.goodwillNote ?? '')} onPress={() => void patch('goodwill', { goodwillNote: goodwill }, 'Saved', clearGoodwill)} />
            {x.goodwillAt && <Txt v="small" color="muted">{`Saved ${dayClock(x.goodwillAt)}`}</Txt>}
            <Note tone="info">It must come without conditions. Never ask for a review in return.</Note>
          </Card>
        </>
      )}
    </Screen>
  );
}
