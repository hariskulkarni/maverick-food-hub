import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Card, Field, Screen, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { saidBy } from '@/lib/menu';
import { useDraft } from '@/lib/support-drafts';

export default function FeedbackReply() {
  const p = useLocalSearchParams<{ id: string; order: string; comment: string; reply: string }>();
  const router = useRouter();
  const { toast } = useFeedback();
  const [text, setText, clear] = useDraft(`feedback/${p.id}`, p.reply);
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    try {
      await api(`/api/admin/feedback/${p.id}`, { method: 'PATCH', json: { action: 'reply', reply: text.trim() } });
      clear();
      toast('Reply posted');
      router.back();
    } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(false); }
  }
  return (
    <Screen title="Reply" sub={`Order ${p.order}`} back footer={<Button icon="send" title="Post reply" busy={busy} disabled={!text.trim() || text.trim() === p.reply} onPress={() => void send()} />}>
      {p.comment ? <Card><Txt translate="no">{p.comment}</Txt></Card> : null}
      <Field label="Your reply" value={text} onChangeText={setText} multiline maxLength={1000} autoFocus hint="Guests can read your reply" style={{ minHeight: 130, textAlignVertical: 'top' }} />
    </Screen>
  );
}
