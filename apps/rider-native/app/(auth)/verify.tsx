/**
 * Login — step 2. Rider enters the 4-digit OTP; on success we store the Bearer
 * token + profile and drop them into the app.
 *
 * When the backend runs with OTP_DEBUG_LOG=true (demo / pre-SMS-provider), or
 * the number is a pre-launch TEST rider account, the request-otp response
 * carries the code — we surface it here ("Demo mode" / "Test account") and
 * pre-fill it, so nobody needs an SMS or the server logs.
 */
import { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  Keyboard,
  KeyboardAvoidingView,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useNoBugPicture } from '../../lib/bug-log';
import { api, ApiError } from '../../lib/api';
import { CODE_LENGTH, NO_CODE_AFTER_S, RESEND_WAIT_S, sendCodeError } from '../../lib/code-in';
import { canReadLoginCode, expectLoginCode, useLoginCode } from '../../lib/login-code';
import { useAuth } from '../../lib/auth';
import { RiderApply } from '../../components/rider-apply';
import { colors, spacing, radius, font, shadow, TOUCH } from '../../lib/theme';

export default function VerifyScreen() {
  useNoBugPicture(true);
  const router = useRouter();
  const { signIn } = useAuth();
  const params = useLocalSearchParams<{ phone: string; devCode?: string; testAccount?: string }>();
  const phone = params.phone ?? '';
  const [devCode, setDevCode] = useState(params.devCode ?? '');
  const [testAccount, setTestAccount] = useState(params.testAccount === '1');

  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [sentAt, setSentAt] = useState(Date.now);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const waited = Math.max(0, Math.floor((now - sentAt) / 1000));
  const resendIn = RESEND_WAIT_S - waited;
  const [resent, setResent] = useState(false);
  const late = resent || waited >= NO_CODE_AFTER_S;

  // The keyboard would hide the buttons of "No code yet?".
  const showLate = late && !code && !devCode;
  useEffect(() => {
    if (showLate) Keyboard.dismiss();
  }, [showLate]);

  // Demo convenience: pre-fill the code when the backend handed it to us.
  useEffect(() => {
    if (devCode) setCode(devCode);
  }, [devCode]);

  const valid = code.length === CODE_LENGTH;

  useLoginCode((c) => {
    setCode(c);
    onVerify(c);
  });

  async function onVerify(entered = code) {
    if (entered.length !== CODE_LENGTH || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.verifyOtp(phone, entered);
      await signIn(res.token, res.rider);
      router.replace('/');
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setError("That code didn't match or has expired, or this number isn't registered as a Flavrly rider. Check the number and the SMS, or resend the code.");
      } else if (e instanceof ApiError && e.status === 403) {
        setError(
          (e.body as { error?: string } | null)?.error === 'suspended'
            ? 'Your account is suspended. Contact Flavrly support.'
            : 'This number is not a rider account.'
        );
      } else {
        setError(e instanceof Error ? e.message : 'Something went wrong.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function onResend() {
    if (resending || resendIn > 0) return;
    setError(null);
    setResending(true);
    expectLoginCode();
    try {
      const res = await api.requestOtp(phone);
      setResent(true);
      setSentAt(Date.now());
      setNow(Date.now());
      if (res.devCode) {
        setDevCode(res.devCode);
        setCode(res.devCode);
      }
      setTestAccount(res.testAccount === true);
    } catch (e) {
      setError(e instanceof ApiError ? sendCodeError(e.status, e.message) : 'Could not resend the code.');
    } finally {
      setResending(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior="padding"
      >
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <Pressable onPress={() => router.back()} style={styles.backButton} accessibilityRole="button">
            <Text style={styles.back}>‹ Change number</Text>
          </Pressable>

          <View style={styles.heading}>
            <Text style={styles.title}>Enter your code</Text>
            <Text style={styles.subtitle}>
              If <Text style={styles.phone}>{phone}</Text> belongs to an approved rider, a code is on its way.
            </Text>
            {canReadLoginCode && !devCode ? (
              <Text style={styles.subtitle}>When the message arrives, tap Allow and the code fills in by itself.</Text>
            ) : null}
          </View>

          {devCode ? (
            <View style={styles.demoHint}>
              <Text style={styles.demoHintLabel}>{testAccount ? 'TEST ACCOUNT' : 'DEMO MODE'}</Text>
              <Text style={styles.demoHintText}>
                {testAccount ? 'No SMS is sent for this test number — your code is ' : "SMS isn't wired up yet — your code is "}
                <Text style={styles.demoHintCode}>{devCode}</Text> (pre-filled
                below).
              </Text>
            </View>
          ) : null}

          <View style={styles.field}>
            <View style={[styles.inputRow, error ? styles.inputRowError : null]}>
              <TextInput
                style={styles.input}
                value={code}
                onChangeText={(t) => {
                  setCode(t.replace(/[^0-9]/g, '').slice(0, CODE_LENGTH));
                  if (error) setError(null);
                }}
                placeholder="••••"
                placeholderTextColor={colors.textMuted}
                keyboardType="number-pad"
                accessibilityLabel="Verification code"
                // The phone offers the code from the text message above the keyboard.
                textContentType="oneTimeCode"
                autoComplete="sms-otp"
                maxLength={CODE_LENGTH}
                autoFocus={!devCode}
                returnKeyType="go"
                onSubmitEditing={() => onVerify()}
              />
            </View>
            {error ? <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text> : null}
          </View>

          <Pressable
            onPress={() => onVerify()}
            disabled={!valid || submitting}
            accessibilityRole="button"
            accessibilityState={{ disabled: !valid, busy: submitting }}
            style={({ pressed }) => [
              styles.button,
              (!valid || submitting) && styles.buttonDisabled,
              pressed && valid && !submitting && styles.buttonPressed,
            ]}
          >
            {submitting ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={[styles.buttonText, !valid && styles.buttonTextDisabled]}>Verify &amp; continue</Text>
            )}
          </Pressable>

          {showLate ? (
            <View style={styles.late} accessibilityLiveRegion="polite">
              <Text style={styles.lateTitle}>No code yet?</Text>
              <Text style={styles.lateText}>1. Your rider application is not approved yet, or you have not applied.</Text>
              <Text style={styles.lateText}>2. Your application has a different mobile number.</Text>
              <Text style={styles.lateText}>3. The signal is weak. Move to an open place and wait a minute.</Text>
              <RiderApply phone={phone} />
              <Pressable onPress={() => router.back()} style={styles.resend} accessibilityRole="button">
                <Text style={styles.resendText}>Change number</Text>
              </Pressable>
            </View>
          ) : null}

          <Pressable
            onPress={onResend}
            disabled={resending || resendIn > 0}
            style={styles.resend}
            accessibilityRole="button"
            accessibilityState={{ disabled: resendIn > 0, busy: resending }}
          >
            <Text style={[styles.resendText, resendIn > 0 && styles.resendWait]}>
              {resending ? 'Sending…' : resendIn > 0 ? `Send again in ${resendIn}s` : 'Send again'}
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  container: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg,
  },
  backButton: { alignSelf: 'flex-start', minHeight: TOUCH, justifyContent: 'center' },
  back: {
    fontSize: font.size.md,
    color: colors.textMuted,
    fontWeight: font.weight.medium,
  },
  heading: { marginTop: spacing.md },
  title: {
    fontSize: font.size.xl,
    fontWeight: font.weight.bold,
    color: colors.text,
  },
  subtitle: {
    marginTop: spacing.sm,
    fontSize: font.size.md,
    color: colors.textMuted,
    lineHeight: 22,
  },
  phone: { color: colors.text, fontWeight: font.weight.semibold },
  demoHint: {
    marginTop: spacing.lg,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  demoHintLabel: {
    fontSize: 12,
    fontWeight: font.weight.bold,
    color: colors.primaryText,
    letterSpacing: 1.5,
    marginBottom: spacing.xs,
  },
  demoHintText: {
    fontSize: font.size.sm,
    color: colors.text,
    lineHeight: 20,
  },
  demoHintCode: { fontWeight: font.weight.bold, color: colors.onPrimarySoft },
  field: { marginTop: spacing.lg },
  inputRow: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    minHeight: 64,
    justifyContent: 'center',
  },
  inputRowError: { borderColor: colors.danger },
  input: {
    fontSize: 28,
    color: colors.text,
    letterSpacing: 12,
    textAlign: 'center',
    fontWeight: font.weight.semibold,
  },
  error: {
    marginTop: spacing.sm,
    color: colors.dangerText,
    fontSize: font.size.sm,
  },
  button: {
    marginTop: spacing.lg,
    minHeight: 56,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.card,
  },
  buttonDisabled: { backgroundColor: colors.border, shadowOpacity: 0, elevation: 0 },
  buttonPressed: { backgroundColor: colors.primaryDark },
  buttonText: {
    color: colors.white,
    fontSize: font.size.md,
    fontWeight: font.weight.bold,
  },
  buttonTextDisabled: { color: colors.textMuted },
  late: {
    marginTop: spacing.lg,
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  lateTitle: { fontSize: font.size.md, fontWeight: font.weight.bold, color: colors.text },
  lateText: { fontSize: font.size.sm, color: colors.text, lineHeight: 20 },
  resend: { marginTop: spacing.sm, minHeight: TOUCH, alignItems: 'center', justifyContent: 'center' },
  resendText: { fontSize: font.size.md, color: colors.primaryText, fontWeight: font.weight.semibold, textAlign: 'center' },
  resendWait: { color: colors.textMuted },
});
