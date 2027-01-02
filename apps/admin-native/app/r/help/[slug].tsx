import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Blocks, setContentLang, useContentLang } from '@/components/help/blocks';
import { ContactSupport } from '@/components/help/contact';
import { Button, Card, Field, Row, Screen, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { day } from '@/lib/format';
import { READ_IN, type Block, type ContentLang } from '@/lib/help';
import { saidBy } from '@/lib/menu';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Article { slug: string; title: string; summary: string; category: { title: string } | null; language: ContentLang; availableLanguages: ContentLang[]; updatedAt: string; blocks: Block[]; related: { slug: string; title: string }[] }

export default function HelpArticle() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const router = useRouter();
  const lang = useContentLang();
  const load = useLoad<{ article: Article }>(`/api/help/articles/${encodeURIComponent(slug)}?lang=${lang}`);
  const a = load.data?.article;
  return (
    <Screen title="Help" back load={load}>
      {a && (
        <>
          <View style={{ gap: space.xs }}>
            {a.category && <Txt v="small" color="primary" translate="no">{a.category.title}</Txt>}
            <Txt v="title" translate="no" accessibilityRole="header">{a.title}</Txt>
            <Txt color="muted" translate="no">{a.summary}</Txt>
            <Txt v="small" color="muted">{`Updated ${day(a.updatedAt)}`}</Txt>
          </View>
          {a.availableLanguages.some((l) => l !== a.language) && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {a.availableLanguages.filter((l) => l !== a.language).map((l) => <Button key={l} small kind="outline" icon="language" title={READ_IN[l]} style={{ minHeight: 48 }} onPress={() => setContentLang(l)} />)}
            </View>
          )}
          <Blocks blocks={a.blocks} />
          <Helpful key={`${a.slug}${a.language}`} slug={a.slug} lang={a.language} />
          {a.related.length > 0 && (
            <Card>
              <Txt v="heading">Related articles</Txt>
              {a.related.map((r) => <Row key={r.slug} raw title={r.title} onPress={() => router.push(`/r/help/${r.slug}`)} />)}
            </Card>
          )}
          <ContactSupport context={`Help article: ${a.title} (${a.slug})`} />
        </>
      )}
    </Screen>
  );
}

function Helpful({ slug, lang }: { slug: string; lang: string }) {
  const { toast } = useFeedback();
  const [vote, setVote] = useState<boolean | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  async function send(helpful: boolean, comment: string | null) {
    setBusy(true);
    try {
      await api(`/api/help/articles/${encodeURIComponent(slug)}/feedback?lang=${lang}`, { json: { helpful, comment } });
      setVote(helpful);
      if (comment) setSent(true);
    } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(false); }
  }
  if (sent) return <Card><Txt>Thank you. Your answer helps us improve this article.</Txt></Card>;
  return (
    <Card>
      <Txt v="heading">Was this article helpful?</Txt>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Button title="Yes" icon="thumbs-up-outline" kind={vote === true ? 'primary' : 'outline'} style={{ flex: 1 }} disabled={busy} onPress={() => void send(true, null)} />
        <Button title="No" icon="thumbs-down-outline" kind={vote === false ? 'primary' : 'outline'} style={{ flex: 1 }} disabled={busy} onPress={() => void send(false, null)} />
      </View>
      {vote !== null && (
        <>
          <Field label={vote ? 'Anything we could add? (optional)' : 'What was missing or unclear? (optional)'} value={text} onChangeText={setText} multiline maxLength={1000} style={{ minHeight: 90, textAlignVertical: 'top' }} />
          <Button kind="soft" title="Send comment" busy={busy} disabled={!text.trim()} onPress={() => void send(vote, text.trim())} />
        </>
      )}
    </Card>
  );
}
