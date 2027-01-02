import { useRouter } from 'expo-router';
import { Badge, Button, Card, Field, Row, Screen, Toggle, Txt } from '@/components/ui';
import { Segments } from '@/components/menu/parts';
import { useEdit, useSave } from '@/components/settings/form';
import { STATUS, stars, useReviewConfig } from '@/components/settings/reviews';
import { api } from '@/lib/api';
import { space } from '@/lib/theme';

const TONES = ['Warm and personal, thank them by name.', 'Brief and professional, one or two sentences.', 'Playful, with a little humour, sign off as the owner.'];

export default function AutoReply() {
  const load = useReviewConfig();
  const router = useRouter();
  const r = load.data?.autoReply;
  const { v, dirty, set } = useEdit(r && { enabled: r.enabled, autoPostMinRating: r.autoPostMinRating, draftMaxRating: r.draftMaxRating, tonePrompt: r.tonePrompt ?? '' });
  const { busy, errors, save } = useSave(dirty);
  const wrong = v && v.draftMaxRating >= v.autoPostMinRating;
  const llm = load.data?.llm;

  return (
    <Screen title="Automatic replies" back load={load} footer={<Button title="Save" busy={busy} disabled={!dirty || !!wrong}
      onPress={() => v && void save(() => api('/api/admin/reviews/config', { json: { ...v, tonePrompt: v.tonePrompt.trim() || null } }), 'Automatic replies saved')} />}>
      {v && llm && (
        <>
          <Card><Row icon="key-outline" title="AI that writes the replies" sub={llm.summary?.model ? String(llm.summary.model) : undefined} right={<Badge {...STATUS[llm.status]} />} onPress={() => router.push('/r/settings/reviews-model' as never)} /></Card>
          <Card style={{ gap: space.lg }}>
            <Toggle title="Reply by itself" sub="Good reviews are answered at once. For poor ones a reply is written and waits for you." value={v.enabled} onChange={(enabled) => set({ enabled })} />
            <Segments label="Post the reply by itself from" value={v.autoPostMinRating} options={stars(1, 5)} onChange={(autoPostMinRating) => set({ autoPostMinRating })} />
            <Segments label="Only write it, and wait for you, up to" value={v.draftMaxRating} options={stars(1, 5)} onChange={(draftMaxRating) => set({ draftMaxRating })} />
            {wrong && <Txt v="small" color="danger" accessibilityRole="alert">The second number must be lower than the first.</Txt>}
          </Card>
          <Card style={{ gap: space.md }}>
            <Field label="How the replies should sound" value={v.tonePrompt} multiline maxLength={1000} error={errors.tonePrompt} onChangeText={(tonePrompt) => set({ tonePrompt })} />
            {TONES.map((t) => <Button key={t} small kind="outline" title={t} style={{ minHeight: 48 }} onPress={() => set({ tonePrompt: t })} />)}
          </Card>
        </>
      )}
    </Screen>
  );
}
