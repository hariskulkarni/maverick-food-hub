/** One conversation: newest at the bottom, the field always above the keyboard, and what was typed is kept. */
import { useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Empty, Screen, Tap, Txt, useFeedback } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { clock, day } from '@/lib/format';
import { saidBy } from '@/lib/menu';
import { chatItems, type ChatItem, type ChatMessage } from '@/lib/support';
import { useDraft } from '@/lib/support-drafts';
import { radius, space, TOUCH, useTheme } from '@/lib/theme';

const MAX = 4000;

export function Chat({ title, sub, right, load, messages, draft, placeholder, send, readOnly, above, top, empty }: {
  title: string; sub?: string; right?: ReactNode; load?: ComponentProps<typeof Screen>['load'] & { reload: () => Promise<void> }; messages: ChatMessage[];
  /** Under which name the unsent text is kept. */ draft: string;
  placeholder: string; send: (text: string) => Promise<unknown>; /** Why this account cannot write here. */ readOnly?: string; above?: ReactNode; top?: ReactNode; empty: string;
}) {
  const { c } = useTheme();
  const { toast } = useFeedback();
  const [text, setText, clear] = useDraft(draft);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const list = useRef<FlatList<ChatItem>>(null);
  const ready = !!text.trim() && !busy;

  async function go() {
    if (sending.current || !text.trim()) return;
    sending.current = true;
    setBusy(true);
    try {
      await send(text.trim());
      clear();
      haptic.done();
      list.current?.scrollToOffset({ offset: 0, animated: true });
    } catch (e) {
      toast(saidBy(e), 'danger');
      // The answer may have been lost after the server had stored it: show what is there before somebody sends it twice.
      void load?.reload();
    } finally { sending.current = false; setBusy(false); }
  }

  return (
    <Screen title={title} sub={sub} back right={right} load={load} scroll={false} top={top}
      footer={readOnly ? <Txt v="small" color="muted">{readOnly}</Txt> : (
        <>
          {above}
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
            <TextInput value={text} onChangeText={setText} placeholder={placeholder} accessibilityLabel={placeholder} placeholderTextColor={c.muted} multiline maxLength={MAX} maxFontSizeMultiplier={1.6}
              style={{ flex: 1, minHeight: TOUCH, maxHeight: 140, borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, backgroundColor: c.bg, color: c.text, fontSize: 15, lineHeight: 22, fontFamily: 'PlusJakartaSans_400Regular', paddingHorizontal: space.lg, paddingVertical: space.md }} />
            <Tap onPress={() => void go()} disabled={!ready} accessibilityLabel="Send" accessibilityState={{ busy, disabled: !ready }}
              style={{ width: TOUCH, height: TOUCH, borderRadius: radius.pill, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
              {busy ? <ActivityIndicator color={c.onPrimary} /> : <Ionicons name="arrow-up" size={22} color={c.onPrimary} />}
            </Tap>
          </View>
          {text.length > MAX - 200 && <Txt v="small" color="muted">{`${MAX - text.length} characters left`}</Txt>}
        </>
      )}>
      {messages.length === 0
        ? <Empty icon="chatbubbles-outline" title="No messages yet" body={empty} />
        : (
          // Inverted and not a FlashList: it stays at the newest message by itself when the keyboard opens or a message arrives.
          <FlatList ref={list} inverted data={chatItems(messages)} keyExtractor={(m) => m.id} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, gap: space.sm }}
            renderItem={({ item: m }) => m.kind === 'day'
              ? <Txt v="small" color="muted" style={{ textAlign: 'center', paddingVertical: space.sm }}>{day(m.at)}</Txt>
              : <Bubble m={m} />} />
        )}
    </Screen>
  );
}

function Bubble({ m }: { m: ChatMessage }) {
  const { c } = useTheme();
  const fg = m.mine ? 'onPrimarySoft' : 'text';
  return (
    <View style={{ alignSelf: m.mine ? 'flex-end' : 'flex-start', maxWidth: '86%', borderRadius: radius.lg, borderBottomRightRadius: m.mine ? 4 : radius.lg, borderBottomLeftRadius: m.mine ? radius.lg : 4, backgroundColor: m.mine ? c.primarySoft : c.card, borderWidth: 1, borderColor: m.mine ? 'transparent' : c.border, paddingHorizontal: space.md, paddingVertical: space.sm, gap: 2 }}>
      {m.author ? <Txt v="small" color={m.mine ? 'onPrimarySoft' : 'muted'} translate="no">{m.author}</Txt> : null}
      <Txt color={fg} translate="no" selectable>{m.body}</Txt>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
        <Txt v="small" num color={m.mine ? 'onPrimarySoft' : 'muted'}>{clock(m.at)}</Txt>
        {m.mine && m.seen && <Ionicons name="checkmark-done" size={15} color={c.onPrimarySoft} accessibilityLabel="Read" />}
      </View>
    </View>
  );
}
