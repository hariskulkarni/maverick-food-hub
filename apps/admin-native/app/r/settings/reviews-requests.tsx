import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Field, Screen, StatTile, Toggle, Txt, useFeedback } from '@/components/ui';
import { Note, Pick, Segments, Ticks } from '@/components/menu/parts';
import { useEdit, useSave } from '@/components/settings/form';
import { stars, useRequests, type Channel } from '@/components/settings/reviews';
import { api } from '@/lib/api';
import { saidBy } from '@/lib/menu';
import { timeText, typedWhole } from '@/lib/menu-rules';
import { numberProblem } from '@/lib/settings-rules';
import { space } from '@/lib/theme';

const CHANNELS: { id: Channel; name: string }[] = [{ id: 'SMS', name: 'SMS' }, { id: 'WHATSAPP', name: 'WhatsApp' }, { id: 'EMAIL', name: 'Email' }];
const HOURS = Array.from({ length: 24 }, (_, h) => ({ id: String(h), label: timeText(h * 60) }));
const SOURCE = { override: 'typed by you', gbp: 'from Google Business Profile', places: 'from your Google listing' } as const;

export default function ReviewRequests() {
  const load = useRequests();
  const { toast } = useFeedback();
  const [reading, setReading] = useState(false);
  const d = load.data;
  const g = d?.config;
  const { v, dirty, set } = useEdit(g && {
    enabled: g.enabled, channels: g.channels, delayMinutes: String(g.delayMinutes), quietStartHour: g.quietStartHour, quietEndHour: g.quietEndHour, reminderEnabled: g.reminderEnabled, reminderAfterHours: String(g.reminderAfterHours),
    frequencyCapDays: String(g.frequencyCapDays), lowRatingThreshold: g.lowRatingThreshold, googleReviewUrlOverride: g.googleReviewUrlOverride ?? '', whatsappTemplateName: g.whatsappTemplateName ?? '', whatsappTemplateLang: g.whatsappTemplateLang ?? '',
  });
  const { busy, errors, save } = useSave(dirty);
  const bad = v && { delay: numberProblem(v.delayMinutes, 0, 10080, true), cap: numberProblem(v.frequencyCapDays, 0, 365, true), after: v.reminderEnabled ? numberProblem(v.reminderAfterHours, 1, 336, true) : null };
  const go = () => v && g && save(() => api('/api/admin/reviews/acquisition', { method: 'PUT', json: {
    ...v, delayMinutes: Number(v.delayMinutes), frequencyCapDays: Number(v.frequencyCapDays), reminderAfterHours: v.reminderEnabled ? Number(v.reminderAfterHours) : g.reminderAfterHours,
  } }), 'Review requests saved');
  async function readGoogle() {
    setReading(true);
    try { await api('/api/admin/reviews/acquisition/resolve-gbp', { json: {} }); toast('Google link updated'); await load.reload(); } catch (e) { toast(saidBy(e), 'danger'); } finally { setReading(false); }
  }
  const quiet = v?.quietStartHour != null && v.quietEndHour != null;

  return (
    <Screen title="Asking for a review" back load={load} footer={<Button title="Save" busy={busy} disabled={!dirty || !v?.channels.length || !bad || !!(bad.delay || bad.cap || bad.after)} onPress={() => void go()} />}>
      {v && d && bad && (
        <>
          <Card><Toggle title="Ask every customer for a review" sub="After delivery or pickup, with a link to rate the order and to review you on Google." value={v.enabled} onChange={(enabled) => set({ enabled })} /></Card>
          <Txt v="heading">Last 30 days</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {([['Requests sent', d.funnel.sent], ['Links opened', d.funnel.clicked], ['Ratings given', d.funnel.feedback], ['Went to Google', d.funnel.googleClicks], ['Asked to stop', d.funnel.optOuts], ['QR codes scanned', d.funnel.qrScans]] as const)
              .map(([label, n]) => <View key={label} style={{ flexBasis: '45%', flexGrow: 1 }}><StatTile label={label} value={String(n)} /></View>)}
          </View>
          <Card style={{ gap: space.md }}>
            <Ticks label="How they are asked" options={CHANNELS} value={v.channels} onChange={(ids) => set({ channels: CHANNELS.map((x) => x.id).filter((x) => ids.includes(x)) })} />
            <Txt v="small" color="muted">The first way that reaches the customer is used.</Txt>
            {!v.channels.length && <Txt v="small" color="danger" accessibilityRole="alert">Choose at least one.</Txt>}
            {v.channels.includes('WHATSAPP') && (
              <>
                {(!d.whatsapp.credentialsConfigured || !v.whatsappTemplateName) && <Note>WhatsApp needs a WhatsApp connection and an approved template. Until then the next way is used.</Note>}
                <Field label="Name of the WhatsApp template" value={v.whatsappTemplateName} autoCapitalize="none" autoCorrect={false} error={errors.whatsappTemplateName} onChangeText={(t) => set({ whatsappTemplateName: t })} />
                <Field label="Language code of the template" value={v.whatsappTemplateLang} autoCapitalize="none" autoCorrect={false} error={errors.whatsappTemplateLang} onChangeText={(t) => set({ whatsappTemplateLang: t })} />
                <Txt v="small" color="muted">The blanks of the template, in this order: restaurant name, order code, rating link, stop link. No offers in the text.</Txt>
              </>
            )}
          </Card>
          <Card style={{ gap: space.lg }}>
            <Field label="Minutes after delivery or pickup" value={v.delayMinutes} keyboardType="number-pad" maxLength={5} error={bad.delay} onChangeText={(t) => set({ delayMinutes: typedWhole(t) })} />
            <Field label="Days before the same customer is asked again" value={v.frequencyCapDays} keyboardType="number-pad" maxLength={3} error={bad.cap} onChangeText={(t) => set({ frequencyCapDays: typedWhole(t) })} />
            <Toggle title="Do not send at night" sub="Requests wait until the morning." value={quiet} onChange={(on) => set({ quietStartHour: on ? 21 : null, quietEndHour: on ? 9 : null })} />
            {quiet && <Pick label="Stop sending at" value={String(v.quietStartHour)} options={HOURS} onChange={(h) => set({ quietStartHour: Number(h) })} />}
            {quiet && <Pick label="Start again at" value={String(v.quietEndHour)} options={HOURS} onChange={(h) => set({ quietEndHour: Number(h) })} />}
            <Toggle title="Remind once if the link was not opened" value={v.reminderEnabled} onChange={(reminderEnabled) => set({ reminderEnabled })} />
            {v.reminderEnabled && <Field label="Hours before the reminder" value={v.reminderAfterHours} keyboardType="number-pad" maxLength={3} error={bad.after} onChangeText={(t) => set({ reminderAfterHours: typedWhole(t) })} />}
            <Segments label="Open a case for unhappy customers at" value={v.lowRatingThreshold} options={stars(1, 4)} onChange={(lowRatingThreshold) => set({ lowRatingThreshold })} />
            <Txt v="small" color="muted">This rating and every lower one.</Txt>
          </Card>
          <Card style={{ gap: space.md }}>
            <Txt v="heading">Google review link</Txt>
            {d.googleLink.url ? <><Txt translate="no" selectable>{d.googleLink.url}</Txt><Txt v="small" color="muted">{SOURCE[d.googleLink.source ?? 'override']}</Txt></>
              : <Note>There is no Google link yet. Connect Google, or type the link below. Customers can rate their order without it.</Note>}
            {d.sources.gbpConnected && <Button kind="outline" title="Use the link of my Business Profile" busy={reading} onPress={() => void readGoogle()} />}
            <Field label="Your own link, used instead" value={v.googleReviewUrlOverride} keyboardType="url" autoCapitalize="none" autoCorrect={false} error={errors.googleReviewUrlOverride} onChangeText={(t) => set({ googleReviewUrlOverride: t })} />
          </Card>
          <Note tone="info">Every customer gets the same request and can go to Google with any rating. Never offer a discount or reward for a review.</Note>
        </>
      )}
    </Screen>
  );
}
