/**
 * "Report a bug" on every screen: a small tab on the right edge, mounted once in app/_layout.tsx.
 * The picture is taken first and the form opens after it, so the form never covers the problem.
 */
import { useEffect, useState } from 'react';
import {
  ActivityIndicator, Dimensions, Image, KeyboardAvoidingView, Modal, PixelRatio, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import NetInfo from '@react-native-community/netinfo';
import * as Application from 'expo-application';
import * as Device from 'expo-device';
import * as ImagePicker from 'expo-image-picker';
import { usePathname } from 'expo-router';
import { captureScreen } from 'react-native-view-shot';
import { API_BASE, getAuthToken } from '../lib/api';
import { bugLog, logPage, pictureAllowed } from '../lib/bug-log';
import { filePart } from '../lib/file-part';
import { colors, font, radius, spacing } from '../lib/theme';

const HIDDEN_NOTE = 'No picture: this screen shows a code, a document or bank details.';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function takePicture(): Promise<{ uri: string | null; note: string | null }> {
  if (!pictureAllowed()) return { uri: null, note: HIDDEN_NOTE };
  try {
    const uri = await Promise.race([captureScreen({ format: 'jpg', quality: 0.8 }), wait(8000).then(() => null)]);
    return uri ? { uri, note: null } : { uri: null, note: 'The picture could not be taken.' };
  } catch {
    return { uri: null, note: 'The picture could not be taken.' };
  }
}

export function BugReport() {
  const path = usePathname();
  const [step, setStep] = useState<'idle' | 'picture' | 'form'>('idle');
  const [picture, setPicture] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [contact, setContact] = useState('');
  const [log, setLog] = useState(bugLog);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => logPage(path), [path]);

  async function shoot() {
    setStep('picture'); // hides the tab and the form
    await wait(350);
    const p = await takePicture();
    setPicture(p.uri);
    setNote(p.note);
    setStep('form');
  }
  function open() {
    setLog(bugLog());
    setError(null);
    setSent(false);
    void shoot();
  }
  function close() {
    setStep('idle');
    setPicture(null);
    if (sent) setMessage('');
  }
  async function attach() {
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6 });
      if (!r.canceled && r.assets[0]) {
        setPicture(r.assets[0].uri);
        setNote(null);
      }
    } catch {
      setError('Your pictures could not be opened. You can send the report without one.');
    }
  }
  async function send() {
    if (message.trim().length < 3) return setError('Tell us in a few words what went wrong.');
    setError(null);
    setSending(true);
    try {
      const { width, height } = Dimensions.get('window');
      const net = await NetInfo.fetch().catch(() => null);
      const form = new FormData();
      form.append('report', JSON.stringify({
        message, contact: contact.trim() || null, path, source: 'rider-app', ...log,
        at: new Date().toISOString(),
        release: `${Application.nativeApplicationVersion ?? '?'} (${Application.nativeBuildVersion ?? '?'})`,
        device: `${Device.manufacturer ?? ''} ${Device.modelName ?? ''}, ${Platform.OS} ${Device.osVersion ?? ''}`.trim(),
        screen: `${Math.round(width)}x${Math.round(height)} @${PixelRatio.get()}`,
        online: net?.isConnected ?? null, pictureNote: picture ? null : note,
      }));
      if (picture) form.append('picture', filePart(picture, 'screen.jpg', 'image/jpeg'));
      const token = getAuthToken();
      const res = await fetch(`${API_BASE}/api/bug-reports`, { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: form });
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) return setError(body?.error ?? 'The report could not be sent. Please try again.');
      setSent(true);
    } catch {
      setError('No connection. Your text is still here, so try again when you are back online.');
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      {step === 'idle' ? (
        <Pressable onPress={open} hitSlop={{ left: 10, top: 4, bottom: 4 }} accessibilityRole="button" accessibilityLabel="Report a bug" style={styles.tab}>
          <Ionicons name="bug-outline" size={15} color={colors.textMuted} />
        </Pressable>
      ) : null}
      <Modal visible={step === 'form'} transparent animationType="slide" onRequestClose={close}>
        <KeyboardAvoidingView style={styles.back} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={styles.sheet}>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
              <View style={styles.head}>
                <Text style={styles.title} accessibilityRole="header">Report a bug</Text>
                <Pressable onPress={close} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
                  <Ionicons name="close" size={24} color={colors.text} />
                </Pressable>
              </View>
              {sent ? (
                <>
                  <Text style={styles.text}>Thank you. The Flavrly team has your report.</Text>
                  <Pressable onPress={close} style={styles.send} accessibilityRole="button"><Text style={styles.sendText}>Done</Text></Pressable>
                </>
              ) : (
                <>
                  <Text style={styles.small}>Goes to the Flavrly team. In danger? Use SOS or call 112 instead.</Text>
                  <View style={styles.row}>
                    {picture
                      ? <Image source={{ uri: picture }} style={styles.preview} resizeMode="contain" accessibilityLabel="The picture that will be sent" />
                      : <View style={[styles.preview, styles.noPicture]}><Text style={styles.small}>{note ?? 'No picture'}</Text></View>}
                    <View style={styles.actions}>
                      <Action icon="camera-outline" label={picture ? 'Retake' : 'Take a picture'} onPress={() => void shoot()} />
                      {picture ? <Action icon="trash-outline" label="Remove" onPress={() => { setPicture(null); setNote('Removed by the sender.'); }} /> : null}
                      <Action icon="image-outline" label="Use my own" onPress={() => void attach()} />
                    </View>
                  </View>
                  <Text style={styles.label}>What went wrong?</Text>
                  <TextInput style={[styles.input, styles.message]} multiline maxLength={4000} value={message} onChangeText={setMessage}
                    placeholder="What did you do, and what happened?" placeholderTextColor={colors.textMuted} accessibilityLabel="What went wrong?" />
                  <Text style={styles.label}>Phone or email, if we may contact you (optional)</Text>
                  <TextInput style={styles.input} maxLength={200} value={contact} onChangeText={setContact} accessibilityLabel="Phone or email, optional" />
                  <Text style={styles.small}>
                    We send the picture as you see it above, the screen name, your account if you are signed in, your phone model and app
                    version, and the last errors, failed requests and screens. Remove the picture if it shows something private.
                  </Text>
                  {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
                  <Pressable onPress={() => void send()} disabled={sending} style={[styles.send, sending && { opacity: 0.6 }]} accessibilityRole="button">
                    {sending ? <ActivityIndicator color={colors.white} /> : <Text style={styles.sendText}>Send report</Text>}
                  </Pressable>
                </>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

function Action({ icon, label, onPress }: { icon: 'camera-outline' | 'trash-outline' | 'image-outline'; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.action} accessibilityRole="button">
      <Ionicons name={icon} size={18} color={colors.primaryText} />
      <Text style={styles.actionText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tab: {
    position: 'absolute', right: 0, top: '38%', width: 24, height: 44, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRightWidth: 0,
    borderTopLeftRadius: radius.sm, borderBottomLeftRadius: radius.sm, opacity: 0.9,
  },
  back: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { maxHeight: '92%', backgroundColor: colors.bg, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  body: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: font.size.lg, fontWeight: font.weight.bold, color: colors.text },
  text: { fontSize: font.size.md, color: colors.text },
  small: { fontSize: font.size.xs, color: colors.textMuted, lineHeight: 17 },
  label: { fontSize: font.size.sm, fontWeight: font.weight.semibold, color: colors.text, marginTop: spacing.xs },
  row: { flexDirection: 'row', gap: spacing.md },
  preview: { width: 110, height: 170, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border },
  noPicture: { alignItems: 'center', justifyContent: 'center', padding: spacing.sm },
  actions: { justifyContent: 'center' },
  action: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48 },
  actionText: { fontSize: font.size.sm, fontWeight: font.weight.semibold, color: colors.primaryText },
  input: {
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, backgroundColor: colors.card, paddingHorizontal: spacing.sm, color: colors.text, fontSize: font.size.md, minHeight: 48 },
  message: { minHeight: 90, paddingTop: spacing.sm, textAlignVertical: 'top' },
  error: { fontSize: font.size.sm, color: colors.dangerText },
  send: { minHeight: 50, paddingVertical: spacing.xs, borderRadius: radius.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginTop: spacing.xs },
  sendText: { color: colors.white, fontSize: font.size.md, fontWeight: font.weight.bold },
});
