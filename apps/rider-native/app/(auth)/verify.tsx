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
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useNoBugPicture } from '../../lib/bug-log';
import { api, ApiError } from '../../lib/api';
import { CODE_LENGTH } from '../../lib/code-in';
import { canReadLoginCode, expectLoginCode, useLoginCode } from '../../lib/login-code';
import { useAuth } from '../../lib/auth';
import { colors, spacing, radius, font, shadow } from '../../lib/theme';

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
        setError('That code is incorrect or has expired.');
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
    if (resending) return;
    setError(null);
    setResending(true);
    expectLoginCode();
    try {
      const res = await api.requestOtp(phone);
      if (res.devCode) {
        setDevCode(res.devCode);
        setCode(res.devCode);
      }
      setTestAccount(res.testAccount === true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not resend the code.');
    } finally {
      setResending(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.container}>
          <Pressable onPress={() => router.back()} hitSlop={12}>
            <Text style={styles.back}>‹ Back</Text>
          </Pressable>

          <View style={styles.heading}>
            <Text style={styles.title}>Enter your code</Text>
            <Text style={styles.subtitle}>
              We sent a 4-digit code to{'\n'}
              <Text style={styles.phone}>{phone}</Text>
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
                // The phone offers the code from the text message above the keyboard.
                textContentType="oneTimeCode"
                autoComplete="sms-otp"
                maxLength={CODE_LENGTH}
                autoFocus={!devCode}
                returnKeyType="go"
                onSubmitEditing={() => onVerify()}
              />
            </View>
            {error ? <Text style={styles.error}>{error}</Text> : null}
          </View>

          <Pressable
            onPress={() => onVerify()}
            disabled={!valid || submitting}
            style={({ pressed }) => [
              styles.button,
              (!valid || submitting) && styles.buttonDisabled,
              pressed && valid && !submitting && styles.buttonPressed,
            ]}
          >
            {submitting ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={styles.buttonText}>Verify &amp; continue</Text>
            )}
          </Pressable>

          <Pressable onPress={onResend} disabled={resending} style={styles.resend}>
            <Text style={styles.resendText}>
              {resending ? 'Sending…' : "Didn't get it? Resend code"}
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  container: {
    flex: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xl,
    paddingBottom: spacing.lg,
  },
  back: {
    fontSize: font.size.md,
    color: colors.textMuted,
    fontWeight: font.weight.medium,
  },
  heading: { marginTop: spacing.xl },
  title: {
    fontSize: font.size.xxl,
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
    fontSize: 10,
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
  field: { marginTop: spacing.xl },
  inputRow: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    height: 64,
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
    marginTop: spacing.xl,
    height: 56,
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
  resend: {
    marginTop: spacing.lg,
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  resendText: {
    fontSize: font.size.sm,
    color: colors.primaryText,
    fontWeight: font.weight.semibold,
  },
});
