import { useState } from 'react';
import { Button, Card, Field, Screen, Toggle, Txt, useFeedback } from '@/components/ui';
import { Segments } from '@/components/menu/parts';
import { useEdit, useSave } from '@/components/settings/form';
import { stars, useResponses } from '@/components/settings/reviews';
import { api } from '@/lib/api';
import { day } from '@/lib/format';
import { saidBy } from '@/lib/menu';
import { typedWhole } from '@/lib/menu-rules';
import { numberProblem } from '@/lib/settings-rules';
import { space } from '@/lib/theme';

export default function ReviewAlerts() {
  const load = useResponses();
  const { toast } = useFeedback();
  const [sending, setSending] = useState(false);
  const s = load.data;
  const { v, changed, dirty, set } = useEdit(s && {
    alertEnabled: s.alertEnabled, alertMaxRating: s.alertMaxRating, alertSms: s.alertSms, alertWhatsapp: s.alertWhatsapp, slaHours: String(s.slaHours),
    escalationEmail: s.escalationEmail ?? '', escalationPhone: s.escalationPhone ?? '', digestEnabled: s.digestEnabled, digestSms: s.digestSms, digestWhatsapp: s.digestWhatsapp,
  });
  const { busy, errors, save } = useSave(dirty);
  const badHours = v ? numberProblem(v.slaHours, 1, 168, true) : null;
  async function test() {
    setSending(true);
    try {
      const { sent } = await api<{ sent: number }>('/api/admin/reviews/digest/test', { json: {} });
      if (sent) toast(sent === 1 ? 'Sent to 1 person' : `Sent to ${sent} people`); else toast('Nothing was sent. Email is not working right now.', 'danger');
    } catch (e) { toast(saidBy(e), 'danger'); } finally { setSending(false); }
  }
  return (
    <Screen title="Alerts and weekly summary" back load={load} footer={<Button title="Save" busy={busy} disabled={!dirty || !!badHours}
      onPress={() => void save(() => api('/api/admin/reviews/response-settings', { method: 'PUT', json: { ...changed, ...(changed.slaHours === undefined ? {} : { slaHours: Number(changed.slaHours) }) } }), 'Saved')} />}>
      {v && s && (
        <>
          <Card style={{ gap: space.md }}>
            <Toggle title="Tell me about poor reviews" sub="By email to the owner and the managers, with a reply ready to send." value={v.alertEnabled} onChange={(alertEnabled) => set({ alertEnabled })} />
            <Segments label="At this rating or lower" value={v.alertMaxRating} options={stars(1, 4)} onChange={(alertMaxRating) => set({ alertMaxRating })} />
            <Toggle title="Also by SMS" value={v.alertSms} onChange={(alertSms) => set({ alertSms })} />
            <Toggle title="Also by WhatsApp" value={v.alertWhatsapp} onChange={(alertWhatsapp) => set({ alertWhatsapp })} />
          </Card>
          <Card style={{ gap: space.lg }}>
            <Txt v="heading">When nobody answers</Txt>
            <Field label="Answer within (hours)" value={v.slaHours} keyboardType="number-pad" maxLength={3} error={badHours ?? errors.slaHours} onChangeText={(t) => set({ slaHours: typedWhole(t) })} />
            <Txt v="small" color="muted">After that a review counts as late, and this person is told once.</Txt>
            <Field label="Email" value={v.escalationEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} error={errors.escalationEmail} onChangeText={(escalationEmail) => set({ escalationEmail })} />
            <Field label="Phone number for SMS" value={v.escalationPhone} keyboardType="phone-pad" error={errors.escalationPhone} onChangeText={(escalationPhone) => set({ escalationPhone })} />
          </Card>
          <Card style={{ gap: space.md }}>
            <Toggle title="Weekly summary" sub="Every Monday at 9:00 AM: rating, answers, praised dishes and problems." value={v.digestEnabled} onChange={(digestEnabled) => set({ digestEnabled })} />
            <Toggle title="Short version by SMS" value={v.digestSms} onChange={(digestSms) => set({ digestSms })} />
            <Toggle title="Short version on WhatsApp" value={v.digestWhatsapp} onChange={(digestWhatsapp) => set({ digestWhatsapp })} />
            {s.digestLastSentAt && <Txt v="small" color="muted">{`Last sent ${day(s.digestLastSentAt)}`}</Txt>}
            <Button kind="outline" icon="send-outline" title="Send me a test now" busy={sending} onPress={() => void test()} />
          </Card>
        </>
      )}
    </Screen>
  );
}
