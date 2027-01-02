import { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Photos, Stars } from '@/components/guests/parts';
import { ReplyBadge, seenReview, type Reviews } from '@/components/guests/reviews';
import { ChoiceSheet, Note } from '@/components/menu/parts';
import { Badge, Button, Card, Empty, Field, Row, Screen, Txt, useFeedback } from '@/components/ui';
import { api, ApiError, type ApiOptions } from '@/lib/api';
import { dayClock } from '@/lib/format';
import { checkReplySafety } from '@/lib/guests-reply-safety';
import { renderTemplate } from '@/lib/guests-templates';
import { saidBy } from '@/lib/menu';
import { useDraft } from '@/lib/support-drafts';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Match { orderId: string; code: string; confidence: number | null; items: { name: string; quantity: number }[]; deliveredAt: string | null; lateByMin: number | null; riderName: string | null }

/** Google's own page for replies: reviews read through Places cannot be answered from outside. */
const GOOGLE_REPLIES = 'https://business.google.com/reviews';
const open = (url: string) => void Linking.openURL(url).catch(() => {});

export default function ReviewScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const load = useLoad<Reviews>(`/api/admin/reviews?id=${encodeURIComponent(id)}`);
  const templates = useLoad<{ templates: { id: string; name: string; body: string }[] }>('/api/admin/reviews/templates').data?.templates ?? [];
  const r = load.data?.reviews[0];
  const reply = r?.reply;
  const base = reply && reply.state !== 'POSTED' && reply.state !== 'SKIPPED' ? reply.text ?? '' : '';
  const [text, setText, clear] = useDraft(`review/${id}`, base);
  const [busy, setBusy] = useState<string | null>(null);
  const [match, setMatch] = useState<Match | null | undefined>(undefined);
  const [aiDraft, setAiDraft] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  useEffect(() => { if (r) seenReview.set(r); }, [r]);

  const places = r?.source === 'places';
  const waiting = reply?.state === 'PENDING_APPROVAL' || reply?.state === 'DRAFT';
  const terms = match ? [match.code, match.riderName, match.riderName?.split(/\s+/)[0]] : [];
  const issues = text.trim() ? checkReplySafety(text, terms) : [];
  const rejected = !!reply && (/reject/i.test(reply.moderationState ?? '') || !!reply.policyViolation);
  const moderating = !rejected && /pending|review/i.test(reply?.moderationState ?? '');

  async function call<T>(what: string, path: string, o: ApiOptions): Promise<T | null> {
    setBusy(what);
    try { return await api<T>(`/api/admin/reviews/${id}/${path}`, { timeoutMs: 60_000, ...o }); } catch (e) {
      toast(saidBy(e), 'danger');
      // 502: Google refused and the server stored it as failed. 0: the answer got lost. Show what is stored.
      if (e instanceof ApiError && (e.status === 502 || e.status === 0)) await load.reload();
      return null;
    } finally { setBusy(null); }
  }
  const done = async (said: string) => { clear(); toast(said); await load.reload(); };

  async function post() {
    const body = text.trim();
    if ((await ask({ title: 'Post this reply on Google?', body: 'Everybody can read it there, under the name of your restaurant.', yes: 'Post reply' })) === null) return;
    const same = waiting && body === (reply?.text ?? '').trim();
    if (await call('post', same ? 'approve' : 'reply', { method: 'POST', json: same ? undefined : { text: body } })) await done('Reply posted');
  }
  async function generate() {
    if (text.trim() && text !== base && (await ask({ title: 'Replace what you typed?', body: 'A new draft takes its place.', yes: 'Write a new draft' })) === null) return;
    if (await call('generate', 'generate', { method: 'POST' })) await done('Draft ready. Read it before you post it.');
  }
  async function save() { if (await call('save', 'reply', { method: 'PUT', json: { text: text.trim() } })) await done('Draft saved'); }
  async function findOrder(again: boolean) {
    const d = await call<{ match: Match | null }>('match', 'order-context', { method: again ? 'POST' : 'GET' });
    if (!d) return;
    setMatch(d.match);
    if (!d.match) toast('No matching order in the 72 hours before this review.', 'info');
  }
  async function placesDraft() { const d = await call<{ text?: string }>('ai', 'draft', { method: 'POST' }); if (d?.text) setAiDraft(d.text); }

  const canPost = !!text.trim() && issues.length === 0 && !busy;
  const footer = !r || places || reply?.state === 'POSTED' ? undefined : (
    <Button icon="send" title={reply?.state === 'FAILED' ? 'Try again' : waiting ? 'Approve and post' : 'Post reply'} busy={busy === 'post'} disabled={!canPost} onPress={() => void post()} />
  );

  return (
    <Screen title="Review" back load={load} footer={footer}>
      {load.data && !r && <Empty icon="star-outline" title="This review is gone" body="It may have been removed on Google." />}
      {r && (
        <>
          <Card>
            {r.reviewerName ? <Txt v="heading" translate="no">{r.reviewerName}</Txt> : <Txt v="heading">Anonymous</Txt>}
            <Stars n={r.rating} />
            <Txt v="small" color="muted">{dayClock(r.reviewCreatedAt)}</Txt>
            {r.comment ? <Txt translate="no" selectable>{r.comment}</Txt> : <Txt color="muted">No text, only stars.</Txt>}
            <Photos label="Photo of the review" items={(r.media ?? []).map((m) => ({ url: m.url, small: m.thumbnailUrl }))} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <ReplyBadge r={r} />
              {r.overdue && <Badge text="Overdue" tone="danger" icon="time-outline" />}
              {places && <Badge text="Read through Google Places" />}
              {r.reviewUpdatedAt && Date.parse(r.reviewUpdatedAt) - Date.parse(r.reviewCreatedAt) > 60_000 && <Badge text="Edited by the guest" />}
            </View>
          </Card>

          {!places && !match && <Button kind="outline" icon="receipt-outline" title={r.hasOrderMatch ? 'Show the likely order' : 'Find the matching order'} busy={busy === 'match'} disabled={!!busy} onPress={() => void findOrder(!r.hasOrderMatch)} />}
          {match && (
            <Card>
              <Row icon="receipt-outline" title={`Likely order ${match.code}`} sub={match.confidence === null ? undefined : `${Math.round(match.confidence * 100)}% sure`} onPress={() => router.push(`/r/orders/${match.orderId}`)} />
              {match.items.length > 0 && <Txt translate="no">{match.items.map((i) => `${i.quantity} × ${i.name}`).join(', ')}</Txt>}
              {match.deliveredAt && <Txt v="small" color="muted">{`Delivered ${dayClock(match.deliveredAt)}`}</Txt>}
              {match.lateByMin !== null && (match.lateByMin > 5 ? <Txt v="small" color="danger">{`${match.lateByMin} min later than promised`}</Txt> : <Txt v="small" color="success">On time</Txt>)}
              <Txt v="small" color="muted">Only for you and the draft. It is never posted.</Txt>
            </Card>
          )}

          {reply?.state === 'POSTED' ? (
            <Card>
              <Txt v="heading">Your reply</Txt>
              <Txt translate="no" selectable>{reply.text}</Txt>
              {reply.postedAt && <Txt v="small" color="muted">{`Posted ${dayClock(reply.postedAt)}`}</Txt>}
              {moderating && <Note>Google is still checking this reply.</Note>}
              {rejected && (
                <>
                  <Note tone="danger">Google rejected this reply.</Note>
                  {reply.policyViolation ? <Txt v="small" color="danger">{`Reason: ${reply.policyViolation}`}</Txt> : null}
                  <Button icon="refresh" title="Write a new draft" busy={busy === 'generate'} onPress={() => void generate()} />
                </>
              )}
              {reply.reviewReplyUrl ? <Button kind="outline" icon="open-outline" title="View on Google" onPress={() => open(reply.reviewReplyUrl!)} /> : null}
            </Card>
          ) : places ? (
            <Card>
              <Txt v="heading">Reply on Google</Txt>
              <Txt color="muted">Google does not take replies to this review from Flavrly. Copy a draft, then paste it on the page of Google.</Txt>
              <Button kind="soft" icon="sparkles-outline" title={aiDraft ? 'Write another draft' : 'Write a draft'} busy={busy === 'ai'} disabled={!!busy} onPress={() => void placesDraft()} />
              {aiDraft && (
                <>
                  <Txt translate="no" selectable>{aiDraft}</Txt>
                  {checkReplySafety(aiDraft, terms).map((i) => <Note key={i.code} tone="danger">{i.message}</Note>)}
                  <Button kind="outline" icon="copy-outline" title="Copy" onPress={() => void Clipboard.setStringAsync(aiDraft).then(() => toast('Copied. Paste it into your reply on Google.'))} />
                </>
              )}
              <Button icon="open-outline" title="Open Google" onPress={() => open(GOOGLE_REPLIES)} />
            </Card>
          ) : (
            <Card>
              <Txt v="heading">{waiting ? (reply?.state === 'DRAFT' ? 'Your saved draft' : 'Suggested reply. Read it before you post it.') : 'Your reply'}</Txt>
              {reply?.holdReason ? <Txt v="small" color="muted">{reply.holdReason}</Txt> : null}
              {reply?.state === 'FAILED' && <Note tone="danger">{`Posting failed: ${reply.error ?? 'Google gave no reason'}`}</Note>}
              <Field label="Reply" value={text} onChangeText={setText} multiline maxLength={4000} placeholder="Write a reply" style={{ minHeight: 130, textAlignVertical: 'top' }} />
              {issues.length > 0 && <Note tone="danger">This reply cannot be posted yet.</Note>}
              {issues.map((i) => <Txt key={i.code} v="small" color="danger">{i.message}</Txt>)}
              <Button kind="soft" icon="sparkles-outline" title={waiting ? 'Write another draft' : 'Write a draft'} busy={busy === 'generate'} disabled={!!busy} onPress={() => void generate()} />
              {templates.length > 0 && <Button kind="outline" icon="document-text-outline" title="Use a template" disabled={!!busy} onPress={() => setChoosing(true)} />}
              <Button kind="plain" icon="save-outline" title="Save the draft" busy={busy === 'save'} disabled={!!busy || !text.trim()} onPress={() => void save()} />
            </Card>
          )}
          <ChoiceSheet open={choosing} title="Use a template" value={null} options={templates.map((x) => ({ id: x.id, label: x.name, raw: true }))} onClose={() => setChoosing(false)}
            onChange={(chosen) => { setChoosing(false); const x = templates.find((y) => y.id === chosen); if (x) setText(renderTemplate(x.body, { name: r.reviewerName, dish: match?.items[0]?.name })); }} />
        </>
      )}
    </Screen>
  );
}
