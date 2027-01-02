import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { ContactSupport } from '@/components/help/contact';
import { LangChips, useContentLang } from '@/components/help/blocks';
import { Card, Empty, Row, Screen, SearchField, Skeleton, Tap, Txt } from '@/components/ui';
import { CONTENT_LANGS, splitHighlight } from '@/lib/help';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Category { slug: string; title: string; description: string | null; articles: { slug: string; title: string }[] }
interface Hit { slug: string; title: string; titleHl: string; summary: string; snippet: string; categoryTitle: string | null }

function Marked({ text, strong }: { text: string; strong?: boolean }) {
  return <Txt v={strong ? 'strong' : 'small'} color={strong ? 'text' : 'muted'} translate="no">{splitHighlight(text).map((p, i) => <Txt key={i} v={strong || p.hit ? 'strong' : 'small'} color={p.hit ? 'primary' : strong ? 'text' : 'muted'} translate="no">{p.v}</Txt>)}</Txt>;
}

function useDebounced(value: string, ms = 350) {
  const [late, set] = useState(value);
  useEffect(() => { const t = setTimeout(() => set(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return late;
}

export default function Help() {
  const router = useRouter();
  const lang = useContentLang();
  const [text, setText] = useState('');
  const q = useDebounced(text).trim();
  const load = useLoad<{ categories: Category[] }>(`/api/help/categories?lang=${lang}`);
  const found = useLoad<{ hits: Hit[] }>(q.length < 2 ? null : `/api/help/search?q=${encodeURIComponent(q)}&lang=${lang}`);
  const open = (slug: string) => router.push(`/help/${slug}`);
  return (
    <Screen title="Help" back load={load}
      top={<>
        <View style={{ paddingHorizontal: space.lg }}><SearchField value={text} onChangeText={(v) => setText(v.slice(0, 100))} placeholder="Search the help" /></View>
        <LangChips available={Object.keys(CONTENT_LANGS)} />
      </>}>
      {q.length >= 2 ? (
        <>
          {found.loading && <Skeleton count={3} height={70} />}
          {found.error && !found.data ? <Txt color="danger">{found.error.message}</Txt> : null}
          {found.data?.hits.length === 0 && <Empty icon="search" title="No article matches" body="Try other words, or clear the search and look through the topics." />}
          {found.data?.hits.map((h) => (
            <Tap key={h.slug} onPress={() => open(h.slug)} accessibilityLabel={h.title}>
              <Card>
                <Marked strong text={h.titleHl} />
                <Marked text={h.snippet || h.summary} />
                {h.categoryTitle ? <Txt v="small" color="muted" translate="no">{h.categoryTitle}</Txt> : null}
              </Card>
            </Tap>
          ))}
        </>
      ) : (
        <>
          {load.data?.categories.length === 0 && <Empty icon="book-outline" title="No help articles yet" />}
          {load.data?.categories.map((x) => (
            <Card key={x.slug}>
              <Txt v="heading" translate="no" accessibilityRole="header">{x.title}</Txt>
              {x.description ? <Txt v="small" color="muted" translate="no">{x.description}</Txt> : null}
              {x.articles.map((a) => <Row key={a.slug} raw title={a.title} onPress={() => open(a.slug)} />)}
            </Card>
          ))}
          <ContactSupport />
        </>
      )}
    </Screen>
  );
}
