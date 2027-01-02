/** One lesson, as a learner sees it. */
import { Linking, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { Button, Txt, useFeedback } from '@/components/ui';
import { parseLesson } from '@/lib/content-markdown';
import type { Kind } from '@/lib/content-training';
import { picture } from '@/lib/menu';
import { radius, space, useTheme } from '@/lib/theme';
import { TextView } from './text-view';

export function LessonView({ lesson: l }: { lesson: { kind: Kind; title: string; body: string; mediaUrl: string | null; items: string[] } }) {
  const { c } = useTheme();
  const { toast } = useFeedback();
  const media = picture(l.mediaUrl);
  return (
    <View style={{ gap: space.md }}>
      <Txt v="title" translate="no" accessibilityRole="header">{l.title}</Txt>
      {l.kind === 'IMAGE' && media ? <Image source={media} contentFit="contain" accessibilityLabel={l.title} style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: radius.md, backgroundColor: c.sunken }} /> : null}
      {l.kind === 'VIDEO' && media ? <Button kind="soft" icon="play-circle" title="Play the video" onPress={() => void Linking.openURL(media).catch(() => toast('No app on this phone can play it.', 'danger'))} /> : null}
      <TextView blocks={parseLesson(l.body)} />
      {l.kind === 'CHECKLIST' && l.items.map((x, i) => <View key={i} accessible style={{ flexDirection: 'row', gap: space.sm }}><Ionicons name="checkmark-circle-outline" size={22} color={c.success} /><Txt translate="no" style={{ flex: 1 }}>{x}</Txt></View>)}
    </View>
  );
}
