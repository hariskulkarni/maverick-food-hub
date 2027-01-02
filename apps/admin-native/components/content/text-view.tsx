/** Draws the blocks of a help article or a lesson with native text and pictures, as readers see them. */
import { Linking, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { Txt, useFeedback } from '@/components/ui';
import { API_BASE } from '@/lib/api';
import type { Block, Inline } from '@/lib/content-markdown';
import { picture } from '@/lib/menu';
import { radius, space, useTheme } from '@/lib/theme';

/** `onArticle`: a link to another help article was pressed. */
export function TextView({ blocks, onArticle }: { blocks: Block[]; onArticle?: (slug: string) => void }) {
  const { c } = useTheme();
  const { toast } = useFeedback();
  const open = (href: string) => {
    if (href.startsWith('help:')) onArticle?.(href.slice(5));
    else Linking.openURL(href.startsWith('/') ? API_BASE + href : href).catch(() => toast('The phone could not open it.', 'danger'));
  };
  const words = (inline: Inline[]) => inline.map((x, i) => x.t === 'link'
    ? <Txt key={i} translate="no" color="primary" accessibilityRole="link" onPress={() => open(x.href)} style={{ textDecorationLine: 'underline' }}>{x.v}</Txt>
    : <Txt key={i} translate="no" style={x.t === 'bold' ? { fontWeight: '700' } : x.t === 'italic' ? { fontStyle: 'italic' } : x.t === 'code' ? { fontFamily: 'monospace', backgroundColor: c.sunken } : undefined}>{x.v}</Txt>);
  return (
    <View style={{ gap: space.md }}>
      {blocks.map((b, i) => {
        if (b.type === 'img') return <Image key={i} source={picture(b.src)} contentFit="contain" accessibilityLabel={b.alt} style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: radius.md, backgroundColor: c.sunken }} />;
        if ('items' in b) return (
          <View key={i} style={{ gap: space.xs }}>
            {b.items.map((it, n) => <View key={n} accessible style={{ flexDirection: 'row', gap: space.sm }}><Txt color="muted" style={{ minWidth: 20 }}>{b.type === 'ol' ? `${n + 1}.` : '•'}</Txt><Txt translate="no" style={{ flex: 1 }}>{words(it)}</Txt></View>)}
          </View>
        );
        if (b.type === 'note') return <View key={i} style={{ flexDirection: 'row', gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: c.sunken }}><Ionicons name="information-circle" size={20} color={c.primary} /><Txt translate="no" style={{ flex: 1 }}>{words(b.inline)}</Txt></View>;
        if (b.type === 'p') return <Txt key={i} translate="no">{words(b.inline)}</Txt>;
        return <Txt key={i} v={b.type === 'h2' ? 'title' : 'heading'} accessibilityRole="header" translate="no">{b.inline.map((x) => x.v).join('')}</Txt>;
      })}
    </View>
  );
}
