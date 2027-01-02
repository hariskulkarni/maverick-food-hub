/** Articles and lessons as native text. Their words come from the server in the reader's language, so the app does not translate them. */
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Chips, Txt } from '@/components/ui';
import { CONTENT_LANGS, type Block, type ContentLang, type Inline } from '@/lib/help';
import { useLang } from '@/lib/i18n';
import { picture } from '@/lib/api';
import { createStore } from '@/lib/store';
import { radius, space, useTheme } from '@/lib/theme';

/** Chosen here, for the articles only; null follows the language of the app. */
const chosen = createStore<ContentLang | null>(null);
export const setContentLang = chosen.set;
export const useContentLang = (): ContentLang => { const app = useLang(); return chosen.useValue() ?? app; };

export function LangChips({ available }: { available: string[] }) {
  const lang = useContentLang();
  const items = (Object.keys(CONTENT_LANGS) as ContentLang[]).filter((l) => available.includes(l));
  return items.length > 1 ? <Chips value={lang} onChange={setContentLang} items={items.map((id) => ({ id, label: CONTENT_LANGS[id] }))} /> : null;
}

/** Pages of the website that this app has too. */
const PAGES: Record<string, string | undefined> = { '/kitchen': '/board', '/kitchen/menu': '/dishes', '/kitchen/help': '/help', '/kitchen/training': '/help/training' };

function Words({ inline }: { inline: Inline[] }) {
  const router = useRouter();
  const { c } = useTheme();
  const target = (href: string): (() => void) | null => {
    if (href.startsWith('help:')) return () => router.push(`/help/${href.slice(5)}`);
    if (!href.startsWith('/')) return () => void Linking.openURL(href).catch(() => {});
    // A page of the website: its screen in the app, or plain words when the app has none.
    const screen = PAGES[href.split(/[?#]/)[0]!];
    return screen ? () => router.push(screen as '/') : null;
  };
  return inline.map((i, n) => {
    const go = i.t === 'link' ? target(i.href) : null;
    return (
      <Txt key={n} v={i.t === 'bold' ? 'strong' : 'body'} translate="no" onPress={go ?? undefined} accessibilityRole={go ? 'link' : undefined} color={go ? 'primary' : 'text'}
        style={[i.t === 'italic' && { fontStyle: 'italic' }, i.t === 'code' && { backgroundColor: c.sunken }, !!go && { textDecorationLine: 'underline' }]}>{i.v}</Txt>
    );
  });
}

/** As wide as the page; its height is known once it is loaded. */
export function Picture({ src, alt }: { src: string; alt: string }) {
  const { c } = useTheme();
  const [ratio, setRatio] = useState(16 / 9);
  return (
    <Image source={picture(src)} accessibilityLabel={alt} accessible contentFit="contain" transition={120}
      onLoad={(e) => { const { width, height } = e.source; if (width && height) setRatio(width / height); }}
      style={{ width: '100%', aspectRatio: ratio, borderRadius: radius.md, backgroundColor: c.sunken }} />
  );
}

export function Blocks({ blocks }: { blocks: Block[] }) {
  const { c } = useTheme();
  return blocks.map((b, n) => {
    if (b.type === 'img') return <Picture key={n} src={b.src} alt={b.alt} />;
    if ('items' in b) {
      return (
        <View key={n} style={{ gap: space.sm }}>
          {b.items.map((item, i) => (
            <View key={i} accessible={!item.some((x) => x.t === 'link')} style={{ flexDirection: 'row', gap: space.sm }}>
              <Txt num color="muted" style={{ minWidth: 20 }}>{b.type === 'ol' ? `${i + 1}.` : '•'}</Txt>
              <Txt translate="no" style={{ flex: 1 }}><Words inline={item} /></Txt>
            </View>
          ))}
        </View>
      );
    }
    if (b.type === 'note') {
      return (
        <View key={n} style={{ flexDirection: 'row', gap: space.sm, backgroundColor: c.primarySoft, borderRadius: radius.md, padding: space.md }}>
          <Ionicons name="information-circle" size={20} color={c.onPrimarySoft} />
          <Txt translate="no" style={{ flex: 1 }}><Words inline={b.inline} /></Txt>
        </View>
      );
    }
    if (b.type === 'p') return <Txt key={n} translate="no"><Words inline={b.inline} /></Txt>;
    return <Txt key={n} v={b.type === 'h2' ? 'title' : 'heading'} translate="no" accessibilityRole="header" style={{ marginTop: space.sm }}>{b.inline.map((i) => i.v).join('')}</Txt>;
  });
}
