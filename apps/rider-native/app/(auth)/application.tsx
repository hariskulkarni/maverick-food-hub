/**
 * "Check my application": for people who applied to ride but have no account yet. A code proves the
 * phone is theirs; nobody is signed in here. As on the website (rider/login/application-status.tsx).
 */
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import { ApplyButton } from '../../components/rider-apply';
import { ScreenHeader } from '../../components/screen-header';
import { api, ApiError, type ApplicationStatus } from '../../lib/api';
import { useNoBugPicture } from '../../lib/bug-log';
import { CODE_LENGTH, nationalDigits, sendCodeError } from '../../lib/code-in';
import { expectLoginCode, stopLoginCode, useLoginCode } from '../../lib/login-code';
import { IST } from '../../lib/ist';
import { colors, font, radius, spacing, TOUCH } from '../../lib/theme';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: IST, day: 'numeric', month: 'short', year: 'numeric' });

export default function ApplicationScreen() {
  useNoBugPicture(true);
  const params = useLocalSearchParams<{ phone?: string }>();
  const [digits, setDigits] = useState(nationalDigits(params.phone ?? ''));
  const [stage, setStage] = useState<'phone' | 'code' | 'none' | 'done'>('phone');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ApplicationStatus | null>(null);
  const phone = `+91${digits}`;
  const ready = stage === 'phone' ? digits.length === 10 : code.length === CODE_LENGTH;

  useLoginCode((c) => {
    if (stage !== 'code') return;
    setCode(c);
    void check(c);
  });

  async function send() {
    if (digits.length !== 10 || busy) return;
    setBusy(true);
    setError(null);
    expectLoginCode();
    try {
      const res = await api.requestApplicationCode(phone);
      setCode(res.devCode ?? '');
      setStage('code');
    } catch (e) {
      stopLoginCode();
      setError(e instanceof ApiError ? sendCodeError(e.status, e.message) : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  async function check(typed = code) {
    if (typed.length !== CODE_LENGTH || busy) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await api.applicationStatus(phone, typed));
      setStage('done');
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setStage('none');
      else if (e instanceof ApiError && e.status === 401) setError("That code didn't match or has expired.");
      else setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScreenHeader title="My application" />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {stage === 'phone' || stage === 'code' ? (
            <>
              <Text style={styles.body}>
                {stage === 'phone'
                  ? 'Enter the mobile number from your application. We text it a code, then show where your application is.'
                  : `If there is an application for ${phone}, a code is on its way. No code? You may have applied with another number, or not yet.`}
              </Text>
              <TextInput
                key={stage}
                style={[styles.input, error ? styles.inputError : null]}
                value={stage === 'phone' ? digits : code}
                onChangeText={(t) => {
                  if (stage === 'phone') setDigits(nationalDigits(t));
                  else setCode(t.replace(/\D/g, '').slice(0, CODE_LENGTH));
                  setError(null);
                }}
                keyboardType="number-pad"
                autoComplete={stage === 'phone' ? 'tel' : 'sms-otp'}
                autoFocus={stage === 'code'}
                placeholder={stage === 'phone' ? '98765 43210' : '••••'}
                placeholderTextColor={colors.textMuted}
                accessibilityLabel={stage === 'phone' ? 'Phone number' : 'Verification code'}
              />
              {error ? <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text> : null}
              <Pressable
                style={({ pressed }) => [styles.primary, !ready && styles.disabled, pressed && styles.pressed]}
                onPress={() => void (stage === 'phone' ? send() : check())}
                disabled={!ready || busy}
                accessibilityRole="button"
                accessibilityState={{ disabled: !ready, busy }}
              >
                {busy ? (
                  <ActivityIndicator color={colors.white} />
                ) : (
                  <Text style={[styles.primaryText, !ready && styles.disabledText]}>{stage === 'phone' ? 'Send verification code' : 'Show status'}</Text>
                )}
              </Pressable>
              {stage === 'code' ? (
                <Pressable style={styles.secondary} onPress={() => { setStage('phone'); setError(null); }} accessibilityRole="button">
                  <Text style={styles.secondaryText}>Change number</Text>
                </Pressable>
              ) : null}
              <ApplyButton />
            </>
          ) : null}

          {stage === 'none' ? (
            <>
              <Text style={styles.body}>{`We couldn't find an application for ${phone}.`}</Text>
              <ApplyButton />
            </>
          ) : null}

          {stage === 'done' && result ? (
            <View style={styles.card}>
              <Text style={styles.muted}>{`Applied on ${day(result.createdAt)}`}</Text>
              {result.status === 'PENDING' ? (
                <>
                  <Text style={styles.title}>Under review</Text>
                  <Text style={styles.body}>Our team is checking your application. Once it is approved, sign in with the same number.</Text>
                </>
              ) : result.status === 'APPROVED' ? (
                <>
                  <Text style={styles.title}>Approved</Text>
                  <Text style={styles.body}>{"Your rider account is still being set up, so sign-in isn't available yet. If this lasts more than a day, contact Flavrly rider support."}</Text>
                </>
              ) : (
                <>
                  <Text style={styles.title}>Not approved</Text>
                  {result.rejectedReason ? (
                    <>
                      <Text style={styles.muted}>Reason</Text>
                      <Text translate="no" style={styles.body}>{result.rejectedReason}</Text>
                    </>
                  ) : null}
                  <Text style={styles.body}>Corrected your details? Apply again with the same phone number, or contact Flavrly rider support.</Text>
                  <ApplyButton label="Apply again" />
                </>
              )}
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  scroll: { padding: spacing.lg, gap: spacing.md },
  card: { padding: spacing.md, gap: spacing.sm, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  title: { fontSize: font.size.lg, fontWeight: font.weight.bold, color: colors.text },
  body: { fontSize: font.size.md, color: colors.text, lineHeight: 23 },
  muted: { fontSize: font.size.sm, color: colors.textMuted },
  input: {
    minHeight: 56,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    color: colors.text,
    fontSize: font.size.lg,
    letterSpacing: 1,
  },
  inputError: { borderColor: colors.danger },
  error: { fontSize: font.size.sm, color: colors.dangerText },
  primary: { minHeight: 56, padding: spacing.sm, borderRadius: radius.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: colors.primaryDark },
  disabled: { backgroundColor: colors.border },
  primaryText: { fontSize: font.size.md, fontWeight: font.weight.bold, color: colors.white, textAlign: 'center' },
  disabledText: { color: colors.textMuted },
  secondary: { minHeight: TOUCH, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { fontSize: font.size.md, fontWeight: font.weight.semibold, color: colors.primaryText },
});
