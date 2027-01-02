import { useState } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, Field, Screen, Tap, Txt, useFeedback } from '@/components/ui';
import { Note } from '@/components/menu/parts';
import { useEdit, useSave } from '@/components/settings/form';
import { useResponses } from '@/components/settings/reviews';
import { api } from '@/lib/api';
import { saidBy } from '@/lib/menu';
import { radius, space, TOUCH, useTheme } from '@/lib/theme';

export default function ReplyRules() {
  const load = useResponses();
  const { c } = useTheme();
  const { toast } = useFeedback();
  const { v, dirty, set } = useEdit(load.data && { skipKeywords: load.data.skipKeywords });
  const { busy, save } = useSave(dirty);
  const [word, setWord] = useState('');
  const [learning, setLearning] = useState(false);
  const words = v?.skipKeywords ?? [];
  const add = () => { const w = word.trim().toLowerCase(); if (w.length >= 2 && !words.includes(w)) set({ skipKeywords: [...words, w] }); setWord(''); };
  async function learn() {
    setLearning(true);
    try {
      const r = await api<{ brandVoiceSummary: string | null; samples: number }>('/api/admin/reviews/brand-voice', { json: {} });
      toast(r.brandVoiceSummary ? 'Learned from your replies' : `At least 3 posted replies are needed. There are ${r.samples}.`, r.brandVoiceSummary ? 'success' : 'info');
      await load.reload();
    } catch (e) { toast(saidBy(e), 'danger'); } finally { setLearning(false); }
  }
  return (
    <Screen title="Words that hold back a reply" back load={load} footer={<Button title="Save" busy={busy} disabled={!dirty} onPress={() => void save(() => api('/api/admin/reviews/response-settings', { method: 'PUT', json: { skipKeywords: words } }), 'Words saved')} />}>
      {v && (
        <>
          <Card style={{ gap: space.md }}>
            <Txt>When a review has one of these words, the reply is never posted by itself. It waits for you.</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {words.map((w) => (
                <Tap key={w} accessibilityLabel={`Remove ${w}`} onPress={() => set({ skipKeywords: words.filter((x) => x !== w) })}
                  style={{ minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, borderRadius: radius.pill, backgroundColor: c.primarySoft }}>
                  <Txt translate="no" style={{ color: c.onPrimarySoft }}>{w}</Txt><Ionicons name="close" size={18} color={c.onPrimarySoft} />
                </Tap>
              ))}
            </View>
            {!words.length && <Note>No word added: good reviews are always answered without you.</Note>}
            <Field label="Add a word" value={word} maxLength={40} autoCapitalize="none" returnKeyType="done" onSubmitEditing={add} onChangeText={setWord} />
            <Button kind="soft" icon="add" title="Add" disabled={word.trim().length < 2 || words.length >= 40} onPress={add} />
          </Card>
          <Card>
            <Txt v="heading">How you write</Txt>
            {load.data?.brandVoiceSummary ? <Txt translate="no">{load.data.brandVoiceSummary}</Txt> : <Txt color="muted">Not learned yet. It is learned from your last 20 posted replies. At least 3 are needed.</Txt>}
            <Button kind="outline" icon="refresh" title="Learn from my replies" busy={learning} onPress={() => void learn()} />
          </Card>
          <Txt v="small" color="muted">Every reply is checked before it is posted: no offers for reviews, no request to change a review, no phone numbers, emails or order details.</Txt>
        </>
      )}
    </Screen>
  );
}
