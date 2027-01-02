/**
 * Support ticket thread — a single ticket's chat-style conversation.
 *
 * Reads the ticket `id` from the route params, shows the subject + status, a
 * message list (rider messages right-aligned saffron, support left-aligned
 * card), and a reply composer pinned to the bottom. Refreshes after sending.
 *
 * Wired to GET/POST /api/rider/support/[id].
 */
import { useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  ActivityIndicator,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ApiError } from '../lib/api';
import { ScreenHeader } from '../components/screen-header';
import {
  growth,
  type TicketThread,
  type TicketStatus,
  type TicketMessage,
} from '../lib/api-growth';
import { colors, spacing, radius, font, shadow } from '../lib/theme';
import { IST } from '../lib/ist';

const STATUS_STYLE: Record<TicketStatus, { bg: string; fg: string; label: string }> = {
  OPEN: { bg: colors.primarySoft, fg: colors.primaryText, label: 'Open' },
  IN_PROGRESS: { bg: colors.warningSoft, fg: colors.warningText, label: 'In progress' },
  WAITING_ON_RIDER: { bg: colors.warningSoft, fg: colors.warningText, label: 'Needs your reply' },
  RESOLVED: { bg: colors.successSoft, fg: colors.successText, label: 'Resolved' },
  CLOSED: { bg: colors.bg, fg: colors.textMuted, label: 'Closed' },
};

function fmtWhen(iso: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: IST });
  const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: IST });
  return `${date} · ${time}`;
}

export default function SupportTicketScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const ticketId = typeof id === 'string' ? id : '';

  const [thread, setThread] = useState<TicketThread | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const load = useCallback(async () => {
    if (!ticketId) {
      setError('Missing ticket.');
      return;
    }
    try {
      setThread(await growth.ticket(ticketId));
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load this ticket.');
    }
  }, [ticketId]);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        await load();
        if (!cancelled) setLoading(false);
      })();
      return () => {
        cancelled = true;
      };
    }, [load])
  );

  async function onSend() {
    const text = reply.trim();
    if (!text || sending || !ticketId) return;
    setSending(true);
    try {
      const updated = await growth.replyTicket(ticketId, text);
      setThread(updated);
      setReply('');
      // Let the list re-render, then scroll to the freshest message.
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not send your reply.');
    } finally {
      setSending(false);
    }
  }

  const status = thread ? STATUS_STYLE[thread.status] : null;
  const isClosed = thread?.status === 'CLOSED';

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScreenHeader title={thread?.subject ?? 'Ticket'} />

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" accessibilityLabel="Loading" color={colors.primaryText} />
        </View>
      ) : error && !thread ? (
        <View style={styles.center}>
          <Ionicons name="alert-circle-outline" size={40} color={colors.textMuted} />
          <Text style={styles.errorText}>{error}</Text>
          <Pressable accessibilityRole="button"
            style={styles.retryBtn}
            onPress={() => {
              setLoading(true);
              load().then(() => setLoading(false));
            }}
          >
            <Text style={styles.retryBtnText}>Try again</Text>
          </Pressable>
        </View>
      ) : thread ? (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior="padding"
          keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
        >
          {/* Status bar */}
          <View style={styles.statusBar}>
            {status ? (
              <View style={[styles.statusChip, { backgroundColor: status.bg }]}>
                <Text style={[styles.statusChipText, { color: status.fg }]}>
                  {status.label}
                </Text>
              </View>
            ) : null}
            <Text style={styles.statusMeta}>
              Opened {fmtWhen(thread.createdAt)}
            </Text>
          </View>

          {error ? <Text style={styles.errorBanner} accessibilityRole="alert">{error}</Text> : null}

          {/* Messages */}
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={styles.messages}
            onContentSizeChange={() =>
              scrollRef.current?.scrollToEnd({ animated: false })
            }
          >
            {thread.messages.map((m: TicketMessage) => {
              const mine = m.fromRider;
              return (
                <View
                  key={m.id}
                  style={[styles.bubbleRow, mine ? styles.bubbleRowMine : styles.bubbleRowTheirs]}
                >
                  <View
                    style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}
                  >
                    {!mine ? (
                      <Text style={styles.bubbleAuthor}>
                        {m.authorName || 'Support'}
                      </Text>
                    ) : null}
                    <Text translate="no" style={[styles.bubbleText, mine && styles.bubbleTextMine]}>
                      {m.body}
                    </Text>
                    <Text style={[styles.bubbleTime, mine && styles.bubbleTimeMine]}>
                      {fmtWhen(m.createdAt)}
                    </Text>
                  </View>
                </View>
              );
            })}
          </ScrollView>

          {/* Composer */}
          {isClosed ? (
            <View style={styles.closedNotice}>
              <Ionicons name="lock-closed" size={15} color={colors.textMuted} />
              <Text style={styles.closedNoticeText}>
                This ticket is closed. Raise a new ticket if you still need help.
              </Text>
            </View>
          ) : (
            <View style={styles.composer}>
              <TextInput
                style={styles.composerInput}
                value={reply}
                onChangeText={setReply}
                placeholder="Type your reply…"
                placeholderTextColor={colors.textMuted}
                multiline
                maxLength={4000}
              />
              <Pressable accessibilityRole="button" accessibilityLabel="Send"
              style={[
                styles.sendBtn,
                  (!reply.trim() || sending) && styles.sendBtnDisabled,
                ]}
                onPress={onSend}
                disabled={!reply.trim() || sending}
              >
                {sending ? (
                  <ActivityIndicator color={colors.white} size="small" />
                ) : (
                  <Ionicons name="arrow-up" size={20} color={colors.white} />
                )}
              </Pressable>
            </View>
          )}
        </KeyboardAvoidingView>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    gap: spacing.md,
  },
  errorText: { fontSize: font.size.sm, color: colors.textMuted, textAlign: 'center' },
  retryBtn: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.primary, minHeight: 48, justifyContent: 'center',
  },
  retryBtnText: {
    color: colors.primaryText,
    fontWeight: font.weight.semibold,
    fontSize: font.size.sm,
  },

  statusBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  statusChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  statusChipText: { fontSize: font.size.xs, fontWeight: font.weight.bold, letterSpacing: 0.5 },
  statusMeta: { fontSize: font.size.xs, color: colors.textMuted },

  errorBanner: {
    backgroundColor: colors.dangerSoft,
    color: colors.dangerText,
    fontSize: font.size.sm,
    padding: spacing.md,
    marginHorizontal: spacing.lg,
    borderRadius: radius.md,
    overflow: 'hidden',
  },

  messages: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg,
    gap: spacing.md,
  },
  bubbleRow: { flexDirection: 'row' },
  bubbleRowMine: { justifyContent: 'flex-end' },
  bubbleRowTheirs: { justifyContent: 'flex-start' },
  bubble: {
    maxWidth: '82%',
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  bubbleMine: {
    backgroundColor: colors.primary,
    borderBottomRightRadius: 4,
  },
  bubbleTheirs: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderBottomLeftRadius: 4,
  },
  bubbleAuthor: {
    fontSize: font.size.xs,
    fontWeight: font.weight.bold,
    color: colors.primaryText,
    marginBottom: 2,
  },
  bubbleText: {
    fontSize: font.size.sm,
    color: colors.text,
    lineHeight: 20,
  },
  bubbleTextMine: { color: colors.white },
  bubbleTime: {
    fontSize: font.size.xs,
    color: colors.textMuted,
    marginTop: 4,
  },
  bubbleTimeMine: { color: colors.white, opacity: 0.8 },

  closedNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  closedNoticeText: {
    flex: 1,
    fontSize: font.size.xs,
    color: colors.textMuted,
    lineHeight: 17,
  },

  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    ...shadow.card,
  },
  composerInput: {
    flex: 1,
    maxHeight: 110,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: font.size.md,
    color: colors.text, minHeight: 48,
  },
  sendBtn: {
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center', width: 48, height: 48, borderRadius: 24,
  },
  sendBtnDisabled: { opacity: 0.5 },
});
