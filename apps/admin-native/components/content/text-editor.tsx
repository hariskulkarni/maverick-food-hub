/** A whole screen to write a long text. The buttons put the website's own marks into it, so the stored form stays the same. */
import { useRef, useState } from 'react';
import { ScrollView, TextInput, View } from 'react-native';
import { FormSheet, Segments } from '@/components/menu/parts';
import { Button, Field, IconButton, Screen, Tap, Txt, type IconName } from '@/components/ui';
import { withLink, withMark, type Block, type Mark, type Range } from '@/lib/content-markdown';
import { radius, space, useTheme } from '@/lib/theme';
import { TextView } from './text-view';

const TOOLS: { mark: Mark; label: string; icon?: IconName; text?: string }[] = [
  { mark: 'h2', label: 'Heading', text: 'H1' }, { mark: 'h3', label: 'Small heading', text: 'H2' }, { mark: 'bold', label: 'Bold', text: 'B' }, { mark: 'italic', label: 'Slanted', text: 'I' },
  { mark: 'ul', label: 'List', icon: 'list' }, { mark: 'ol', label: 'Numbered steps', text: '1.' }, { mark: 'note', label: 'Note', icon: 'information-circle-outline' }, { mark: 'code', label: 'Code', icon: 'code-slash' },
];
/** `link`: why an address may not be used, or null. */
export function TextEditor({ title, value, max, marks, blocks, link, linkHint, onChange, onClose }: {
  title: string; value: string; max: number; marks: Mark[]; blocks: (text: string) => Block[]; link: (href: string) => string | null; linkHint: string; onChange: (text: string) => void; onClose: () => void;
}) {
  const { c } = useTheme();
  const [side, setSide] = useState<'write' | 'see'>('write');
  const at = useRef<Range>({ start: value.length, end: value.length });
  /** Set for one moment after a button, to put the cursor in its place. */
  const [put, setPut] = useState<Range | undefined>();
  const [linking, setLinking] = useState<{ words: string; href: string; at: Range } | null>(null);
  const use = (x: { text: string; at: Range }) => { if (x.text.length > max) return; onChange(x.text); at.current = x.at; setPut(x.at); };
  const wrong = linking?.href.trim() ? link(linking.href.trim()) : null;
  return (
    <Screen title={title} scroll={false} top={<View style={{ paddingHorizontal: space.lg }}><Segments label="" value={side} onChange={setSide} options={[{ id: 'write', label: 'Write' }, { id: 'see', label: 'See it' }]} /></View>}
      footer={(
        <>
          {side === 'write' && (
            <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs }}>
              {TOOLS.filter((t) => marks.includes(t.mark)).map((t) => t.icon ? <IconButton key={t.mark} icon={t.icon} label={t.label} onPress={() => use(withMark(value, at.current, t.mark))} />
                : <Tap key={t.mark} accessibilityLabel={t.label} onPress={() => use(withMark(value, at.current, t.mark))} style={{ minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center' }}><Txt v="strong" color="primary" translate="no">{t.text!}</Txt></Tap>)}
              <IconButton icon="link" label="Link" onPress={() => setLinking({ words: value.slice(at.current.start, at.current.end), href: '', at: at.current })} />
            </ScrollView>
          )}
          <Button icon="checkmark" title="Done" onPress={onClose} />
        </>
      )}>
      {side === 'write' ? (
        <TextInput value={value} onChangeText={onChange} multiline maxLength={max} accessibilityLabel={title} placeholder="Write here" placeholderTextColor={c.muted} selection={put} textAlignVertical="top"
          onSelectionChange={(e) => { at.current = e.nativeEvent.selection; if (put) setPut(undefined); }}
          style={{ flex: 1, margin: space.lg, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, color: c.text, fontSize: 16, lineHeight: 24 }} />
      ) : (
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space.xl }}>{value.trim() ? <TextView blocks={blocks(value)} /> : <Txt color="muted">Nothing is written yet.</Txt>}</ScrollView>
      )}
      {linking && (
        <FormSheet open title="Link" save="Put it in" dirty={false} canSave={!!linking.words.trim() && !!linking.href.trim() && !wrong && !/[[\]]/.test(linking.words)} onClose={() => setLinking(null)}
          onSave={() => { use(withLink(value, linking.at, linking.words.trim(), linking.href.trim())); setLinking(null); }}>
          <Field label="Words to press" value={linking.words} onChangeText={(words) => setLinking({ ...linking, words })} />
          <Field label="Address" hint={linkHint} error={wrong} value={linking.href} autoCapitalize="none" autoCorrect={false} keyboardType="url" onChangeText={(href) => setLinking({ ...linking, href: href.replace(/\s/g, '') })} />
        </FormSheet>
      )}
    </Screen>
  );
}
