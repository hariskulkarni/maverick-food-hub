/**
 * Digital collection for a cash-on-delivery order.
 *
 * A large share of doorstep "cash" orders end with the customer wanting to pay
 * by UPI. Without this the rider either refuses, or takes the money into some
 * personal account and still owes Flavrly cash. This card lets them take it
 * properly: tap, hand over the phone (or show the UPI QR), and the amount stops
 * counting against their cash-in-hand the moment PhonePe confirms.
 *
 * Deliberately NOT the PhonePe mobile SDK. It opens the same PayPage URL the
 * web checkout uses, in an in-app browser, so a rider-collected payment lands
 * in exactly the same capture path (webhook → status API → reconcile) as a
 * customer-collected one. One code path, one set of guarantees, no native
 * module to keep in sync across Expo upgrades.
 *
 * Trust boundary: this component never sends an amount. The backend charges the
 * order total and confirms server-to-server with PhonePe. "Browser closed" is
 * treated as "unknown", never as "paid" — only our server can say that. The same goes for cash: "Take cash instead"
 * asks the server to close the page first, and the rider is told to take cash only when that worked.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';
import { payments } from '../lib/api-payments';
import { ApiError } from '../lib/api';
import { colors, radius, spacing } from '../lib/theme';

type Phase = 'idle' | 'opening' | 'waiting' | 'paid' | 'failed' | 'closing' | 'cash';

/** Fast at first, then backing off — most UPI intent payments settle in seconds. */
const POLL_SCHEDULE_MS = [1500, 2000, 2500, 3000, 4000, 5000, 6000, 8000];
const MAX_POLL_MS = 4 * 60_000;

interface Props {
  assignmentId: string;
  /** Order total, for the button label. */
  amount: number;
  /** Fired once the payment is confirmed captured, so the parent can refresh. */
  onCollected?: () => void;
}

export function CollectOnlineCard({ assignmentId, amount, onCollected }: Props) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  /** Goes up when the rider chooses cash, so an answer still on its way to the old wait is ignored. */
  const run = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (pollTimer.current) clearTimeout(pollTimer.current);
    };
  }, []);

  const poll = useCallback(
    (startedAt: number, attempt: number) => {
      if (!mounted.current) return;
      const mine = run.current;
      payments
        .digitalCollectionStatus(assignmentId)
        .then((res) => {
          if (!mounted.current || run.current !== mine) return;
          if (res.state === 'COMPLETED') {
            setPhase('paid');
            onCollected?.();
            return;
          }
          // `indeterminate` = we could not reach PhonePe. Not a failure —
          // never tell a rider a payment failed when we don't actually know.
          if (res.state === 'FAILED' && !res.indeterminate) {
            setPhase('failed');
            setError(res.error ?? 'The payment did not go through.');
            return;
          }
          schedule(startedAt, attempt + 1);
        })
        .catch(() => {
          // Network blip on our own API — keep waiting.
          schedule(startedAt, attempt + 1);
        });

      function schedule(started: number, next: number) {
        if (!mounted.current || run.current !== mine) return;
        if (Date.now() - started > MAX_POLL_MS) {
          setPhase('failed');
          setError("Still not confirmed. Ask the customer to check their UPI or bank app. If the money has left their account, do not take cash: try again, or message support.");
          return;
        }
        const delay = POLL_SCHEDULE_MS[Math.min(next, POLL_SCHEDULE_MS.length - 1)];
        pollTimer.current = setTimeout(() => poll(started, next), delay);
      }
    },
    [assignmentId, onCollected],
  );

  const start = useCallback(async () => {
    setPhase('opening');
    setError(null);
    try {
      const session = await payments.startDigitalCollection(assignmentId);
      const url = session.payment?.redirectUrl;
      if (!url) throw new Error('The payment gateway did not return a checkout link.');

      setPhase('waiting');
      // Blocks until the rider dismisses the browser. Whatever it returns is a
      // UI hint only — the server decides whether money moved.
      await WebBrowser.openBrowserAsync(url, { showTitle: true, enableBarCollapsing: true });
      if (!mounted.current) return;
      poll(Date.now(), 0);
    } catch (e) {
      if (!mounted.current) return;
      setPhase('failed');
      const msg =
        e instanceof ApiError ? e.message : (e as Error).message || 'Could not start the payment.';
      setError(msg);
    }
  }, [assignmentId, poll]);

  const takeCash = useCallback(async () => {
    run.current += 1;
    if (pollTimer.current) clearTimeout(pollTimer.current);
    setPhase('closing');
    setError(null);
    try {
      const res = await payments.takeCashInstead(assignmentId);
      if (!mounted.current) return;
      if (res.state === 'PAID') {
        setPhase('paid');
        onCollected?.();
        return;
      }
      setPhase(res.state === 'UNSURE' ? 'failed' : 'cash');
      setError(res.message);
    } catch (e) {
      if (!mounted.current) return;
      setPhase('failed');
      setError(
        e instanceof ApiError && e.status >= 400 && e.status < 500
          ? e.message
          : 'We could not check the payment page, so it may still be open. Do not take cash yet. Check your connection and tap Take cash instead again.',
      );
    }
  }, [assignmentId, onCollected]);

  const confirmStart = useCallback(() => {
    Alert.alert(
      'Collect digitally?',
      `The customer pays ₹${amount.toFixed(2)} by UPI or card on your phone. Don't take cash as well.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Open payment page', onPress: start },
      ],
    );
  }, [amount, start]);

  if (phase === 'paid') {
    return (
      <View style={[styles.card, styles.cardPaid]}>
        <Ionicons name="checkmark-circle" size={22} color={colors.successText} />
        <View style={styles.body}>
          <Text style={styles.titlePaid}>Paid digitally — ₹{amount.toFixed(2)}</Text>
          <Text style={styles.hint}>Don&apos;t collect any cash for this order.</Text>
        </View>
      </View>
    );
  }

  if (phase === 'cash') {
    return (
      <View style={styles.card}>
        <View style={styles.header}>
          <Ionicons name="cash-outline" size={20} color={colors.primaryText} />
          <Text style={styles.title}>Cash payment</Text>
        </View>
        <Text style={styles.hint}>{error}</Text>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Ionicons name="qr-code-outline" size={20} color={colors.primaryText} />
        <Text style={styles.title}>Customer wants to pay digitally?</Text>
      </View>
      <Text style={styles.hint}>
        Take ₹{amount.toFixed(2)} by UPI or card instead of cash. It won&apos;t count against your
        cash-in-hand.
      </Text>

      {phase === 'waiting' || phase === 'closing' ? (
        <View style={styles.waiting}>
          <ActivityIndicator color={colors.primaryText} />
          <Text style={styles.waitingText}>{phase === 'closing' ? 'Closing the payment page…' : 'Confirming payment…'}</Text>
        </View>
      ) : (
        <Pressable accessibilityRole="button"
          style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
          onPress={confirmStart}
          disabled={phase === 'opening'}
        >
          {phase === 'opening' ? (
            <ActivityIndicator color={colors.primaryText} />
          ) : (
            <Text style={styles.buttonText}>
              {phase === 'failed' ? 'Try digital payment again' : 'Collect via UPI / Card'}
            </Text>
          )}
        </Pressable>
      )}

      {phase === 'waiting' || phase === 'failed' ? (
        <Pressable accessibilityRole="button" style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]} onPress={takeCash}>
          <Text style={styles.buttonText}>Take cash instead</Text>
        </Pressable>
      ) : null}

      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  cardPaid: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderColor: colors.success,
    backgroundColor: colors.successSoft,
  },
  body: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { fontSize: 15, fontWeight: '600', color: colors.text, flex: 1 },
  titlePaid: { fontSize: 15, fontWeight: '600', color: colors.successText },
  hint: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
  button: {
    marginTop: spacing.xs,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
    paddingVertical: 12,
    alignItems: 'center', minHeight: 48, justifyContent: 'center',
  },
  buttonPressed: { opacity: 0.7 },
  buttonText: { color: colors.onPrimarySoft, fontWeight: '600', fontSize: 15 },
  waiting: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 12 },
  waitingText: { color: colors.textMuted, fontSize: 14 },
  error: { color: colors.dangerText, fontSize: 13, marginTop: spacing.xs },
});
