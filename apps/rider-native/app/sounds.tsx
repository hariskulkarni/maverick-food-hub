/**
 * Sounds: for every kind of alert its sound, loudness and vibration. Each change is saved at once on this phone.
 * Android plays the sounds itself, so the choices also work with the app closed.
 */
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { ScreenHeader } from '../components/screen-header';
import { t } from '../lib/i18n';
import { alarm } from '../lib/order-watch';
import { EVENT_TEXT, isOwn, LEVELS, minLevel, REFUSED_TEXT, SOUNDS, VIBRATIONS, type SoundChoice, type SoundEvent } from '../lib/sounds';
import { colors, font, radius, shadow, spacing, TOUCH } from '../lib/theme';

export default function SoundsScreen() {
  const [choices, setChoices] = useState<SoundChoice[]>(() => alarm?.choices() ?? []);
  const [open, setOpen] = useState<SoundEvent | null>('new');
  const [playing, setPlaying] = useState<SoundEvent | null>(null);
  const [adding, setAdding] = useState(false);

  const stop = useCallback(() => {
    alarm?.stop();
    setPlaying(null);
  }, []);
  useFocusEffect(useCallback(() => stop, [stop]));
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      if (!alarm?.plays()) setPlaying(null);
    }, 400);
    return () => clearInterval(id);
  }, [playing]);

  function play(event: SoundEvent) {
    alarm?.play(event);
    setPlaying(event);
  }

  function change(c: SoundChoice, next: Partial<SoundChoice>) {
    const { event, sound, level, vibration } = { ...c, ...next };
    alarm?.choose(event, sound, level, vibration);
    setChoices(alarm?.choices() ?? []);
    play(event);
  }

  async function add(event: SoundEvent, from: 'phone' | 'file') {
    if (adding) return;
    stop();
    setAdding(true);
    try {
      let picked: { uri: string; name: string } | null = null;
      if (from === 'phone') picked = (await alarm?.pickPhoneSound(t('Phone sounds'))) ?? null;
      else {
        const file = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: false });
        if (!file.canceled) picked = file.assets[0];
      }
      if (!picked) return;
      const refused = await alarm?.addSound(event, picked.uri, picked.name);
      if (refused) return Alert.alert('This sound cannot be used', REFUSED_TEXT[refused]);
      setChoices(alarm?.choices() ?? []);
      play(event);
    } catch {
      Alert.alert('This sound cannot be used', REFUSED_TEXT.unreadable);
    } finally {
      setAdding(false);
    }
  }

  function askReset() {
    Alert.alert('Back to standard?', 'Everything on this page becomes as it was after the install. Your own sounds are removed from the app.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Back to standard',
        style: 'destructive',
        onPress: () => {
          stop();
          alarm?.reset();
          setChoices(alarm?.choices() ?? []);
        },
      },
    ]);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScreenHeader title="Sounds" />
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.lead}>Every change is saved at once, on this phone only.</Text>
        {choices.map((c) => (
          <EventCard
            key={c.event}
            choice={c}
            open={open === c.event}
            playing={playing === c.event}
            adding={adding}
            onOpen={() => setOpen(open === c.event ? null : c.event)}
            onPlay={() => (playing === c.event ? stop() : play(c.event))}
            onChange={(next) => change(c, next)}
            onAdd={(from) => void add(c.event, from)}
          />
        ))}
        <View style={styles.card}>
          <Text style={styles.title}>Good to know</Text>
          <Text style={styles.body}>New and cancelled orders follow the alarm volume of the phone. The others follow the notification volume, and make no sound when the phone is silent.</Text>
          <Text style={styles.body}>All choices also work when the phone is locked and when you swipe the app away.</Text>
          <Text style={styles.body}>If you press &quot;Force stop&quot; in the phone settings, nothing rings until you open the app again.</Text>
          <Text style={styles.body}>A volume or sound that you change for Flavrly in the phone settings goes before these choices.</Text>
        </View>
        <Pressable style={styles.reset} onPress={askReset} accessibilityRole="button">
          <Text style={styles.resetText}>Back to standard</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

function EventCard({ choice: c, open, playing, adding, onOpen, onPlay, onChange, onAdd }: {
  choice: SoundChoice;
  open: boolean;
  playing: boolean;
  adding: boolean;
  onOpen: () => void;
  onPlay: () => void;
  onChange: (next: Partial<SoundChoice>) => void;
  onAdd: (from: 'phone' | 'file') => void;
}) {
  const { title, about } = EVENT_TEXT[c.event];
  const own = isOwn(c.sound);
  const silent = c.sound === 'silent';
  const min = minLevel(c.event);
  const step = (level: number) => level >= min && level <= 5 && level !== c.level && onChange({ level });
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Pressable style={styles.headText} onPress={onOpen} accessibilityRole="button" accessibilityState={{ expanded: open }}>
          <View style={styles.flex}>
            <Text style={styles.title}>{title}</Text>
            {own ? <Text translate="no" style={styles.now}>{c.name || t('My own sound')}</Text> : <Text style={styles.now}>{SOUNDS.find((s) => s.id === c.sound)?.name ?? 'Silent'}</Text>}
          </View>
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={22} color={colors.textMuted} />
        </Pressable>
        <Pressable
          style={styles.play}
          onPress={onPlay}
          accessibilityRole="button"
          accessibilityLabel={`${playing ? t('Stop') : t('Play')}: ${t(title)}`}
        >
          <Ionicons name={playing ? 'stop' : 'play'} size={22} color={colors.white} />
          <Text style={styles.playText}>{playing ? 'Stop' : 'Play'}</Text>
        </Pressable>
      </View>
      {c.missing ? <Text style={styles.warn}>Your own sound is gone or damaged. The standard sound plays. Choose a sound again.</Text> : null}
      {open ? (
        <>
          <Text style={styles.body}>{about}</Text>

          <Text style={styles.label}>Sound</Text>
          <View style={styles.chips} accessibilityRole="radiogroup">
            {(c.event === 'new' ? SOUNDS : [...SOUNDS, { id: 'silent', name: 'Silent' }]).map((s) => (
              <Chip key={s.id} text={s.name} on={c.sound === s.id} onPress={() => onChange({ sound: s.id })} />
            ))}
          </View>
          <View style={styles.chips}>
            <Pick icon="phone-portrait-outline" text="Phone sounds" busy={adding} onPress={() => onAdd('phone')} />
            <Pick icon="folder-open-outline" text="My own file" busy={adding} onPress={() => onAdd('file')} />
          </View>
          {own ? (
            <View style={styles.ownRow}>
              <Ionicons name="musical-notes" size={20} color={colors.onPrimarySoft} />
              <Text translate="no" style={styles.ownName}>{c.name || t('My own sound')}</Text>
              <Pressable
                style={styles.remove}
                onPress={() => onChange({ sound: STANDARD[c.event] })}
                accessibilityRole="button"
                accessibilityLabel={t('Remove my own sound')}
              >
                <Text style={styles.pickText}>Remove</Text>
              </Pressable>
            </View>
          ) : null}
          {own && c.event === 'new' ? <Text style={styles.warn}>Tap Play and listen as you would on the road. The app cannot tell when your own sound is too quiet.</Text> : null}
          <Text style={styles.small}>MP3 or another sound file, up to 10 MB. Its first 30 seconds are played. It stays on this phone.</Text>

          {silent ? null : (
            <>
              <Text style={styles.label}>Volume</Text>
              <View
                style={styles.level}
                accessible
                accessibilityRole="adjustable"
                accessibilityLabel={`${t('Volume')}: ${t(title)}`}
                accessibilityValue={{ min, max: 5, now: c.level, text: t(`${c.level} of 5`) }}
                accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                onAccessibilityAction={(e) => step(c.level + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
              >
                {LEVELS.map((n) => (
                  <Pressable key={n} style={styles.bar} disabled={n < min} onPress={() => step(n)}>
                    <View style={[styles.barFill, { height: 10 + n * 7 }, n <= c.level && styles.barOn, n < min && styles.barFixed]} />
                    <Text style={[styles.barText, n === c.level && styles.barTextOn]}>{n}</Text>
                  </Pressable>
                ))}
              </View>
            </>
          )}
          {c.event === 'new' ? <Text style={styles.small}>Never silent and never below 3: an order that nobody hears is lost.</Text> : null}

          <Text style={styles.label}>Vibration</Text>
          <View style={styles.chips} accessibilityRole="radiogroup">
            {VIBRATIONS.map((v, i) => (
              <Chip key={v} text={v} on={c.vibration === i} onPress={() => onChange({ vibration: i })} />
            ))}
          </View>
        </>
      ) : null}
    </View>
  );
}

/** Same as in Sounds.kt. */
const STANDARD: Record<SoundEvent, string> = { new: 'alarm', changed: 'chime', cancelled: 'falling', messages: 'ping' };

function Chip({ text, on, onPress }: { text: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable style={[styles.chip, on && styles.chipOn]} onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: on }}>
      <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={18} color={on ? colors.onPrimarySoft : colors.textMuted} />
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{text}</Text>
    </Pressable>
  );
}

function Pick({ icon, text, busy, onPress }: { icon: keyof typeof Ionicons.glyphMap; text: string; busy: boolean; onPress: () => void }) {
  return (
    <Pressable style={styles.pick} onPress={onPress} disabled={busy} accessibilityRole="button" accessibilityState={{ disabled: busy }}>
      {busy ? <ActivityIndicator color={colors.primaryText} /> : <Ionicons name={icon} size={20} color={colors.primaryText} />}
      <Text style={styles.pickText}>{text}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  scroll: { padding: spacing.md, gap: spacing.md },
  lead: { fontSize: font.size.md, color: colors.text, lineHeight: 22 },
  card: { backgroundColor: colors.card, borderRadius: radius.md, padding: spacing.md, gap: spacing.sm, ...shadow.card },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  headText: { flexGrow: 1, flexShrink: 1, flexBasis: 160, minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { fontSize: font.size.md, fontWeight: font.weight.bold, color: colors.text },
  now: { fontSize: font.size.sm, color: colors.textMuted },
  body: { fontSize: font.size.sm, color: colors.textMuted, lineHeight: 20 },
  small: { fontSize: font.size.sm, color: colors.textMuted, lineHeight: 20 },
  label: { fontSize: font.size.md, fontWeight: font.weight.semibold, color: colors.text, marginTop: spacing.sm },
  warn: { fontSize: font.size.sm, color: colors.warningText, backgroundColor: colors.warningSoft, padding: spacing.sm, borderRadius: radius.sm, lineHeight: 20 },
  play: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, borderRadius: radius.sm, backgroundColor: colors.primary },
  playText: { fontSize: font.size.md, fontWeight: font.weight.bold, color: colors.white },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { flexGrow: 1, minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border },
  chipOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  chipText: { fontSize: font.size.md, color: colors.text, flexShrink: 1 },
  chipTextOn: { color: colors.onPrimarySoft, fontWeight: font.weight.semibold },
  pick: { flexGrow: 1, minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.primary },
  pickText: { fontSize: font.size.md, fontWeight: font.weight.semibold, color: colors.primaryText, flexShrink: 1 },
  ownRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, paddingLeft: spacing.md, borderRadius: radius.sm, backgroundColor: colors.primarySoft },
  ownName: { flexGrow: 1, flexShrink: 1, flexBasis: 120, fontSize: font.size.md, color: colors.onPrimarySoft },
  remove: { minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: spacing.md },
  level: { flexDirection: 'row', gap: spacing.sm },
  bar: { flex: 1, minHeight: 76, justifyContent: 'flex-end', alignItems: 'center', gap: spacing.xs },
  barFill: { alignSelf: 'stretch', borderRadius: radius.sm, backgroundColor: colors.border },
  barOn: { backgroundColor: colors.primary },
  barFixed: { opacity: 0.5 },
  barText: { fontSize: font.size.sm, color: colors.textMuted },
  barTextOn: { color: colors.text, fontWeight: font.weight.bold },
  reset: { minHeight: 52, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, borderWidth: 1, borderColor: colors.primary, padding: spacing.sm },
  resetText: { fontSize: font.size.md, fontWeight: font.weight.semibold, color: colors.primaryText, textAlign: 'center' },
});
