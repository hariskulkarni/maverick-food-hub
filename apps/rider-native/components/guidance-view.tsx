/**
 * Turn-by-turn directions on the whole screen: the next turn in large letters, the
 * map that follows the rider, and a voice. Nothing here needs typing. The screen
 * stays on only while this is open.
 */
import { useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useKeepAwake } from 'expo-keep-awake';
import * as Speech from 'expo-speech';
import { colors, font, radius, spacing } from '../lib/theme';
import {
  distanceText,
  OFF_ROUTE_FIXES,
  spokenText,
  stepText,
  USABLE_FIX_M,
  whatToSay,
  type GuideLang,
  type Said,
  type Track,
} from '../lib/guidance';
import type { NavTarget } from '../lib/maps-nav';
import type { RouteStep } from '../lib/route';
import { getTrainingLang, readCache, writeCache } from '../lib/training-cache';
import type { useRiderRoute } from '../lib/use-rider-route';
import { DeliveryMap } from './delivery-map';
import { AtStopNote, GoogleMapsButton } from './route-card';

const PREFS_KEY = 'guide_prefs';

interface GuidePrefs {
  muted: boolean;
  lang: GuideLang;
}

/** An arrow pointing up, turned by this many degrees. */
const TURN: Partial<Record<RouteStep['kind'], number>> = {
  'slight-left': -45,
  left: -90,
  'sharp-left': -135,
  'slight-right': 45,
  right: 90,
  'sharp-right': 135,
};

function StepIcon({ kind }: { kind: RouteStep['kind'] }) {
  const name = kind === 'arrive' ? 'flag' : kind === 'uturn' ? 'return-down-back' : kind === 'roundabout' ? 'sync' : 'arrow-up';
  return (
    <Ionicons name={name} size={56} color={colors.white} style={{ transform: [{ rotate: `${TURN[kind] ?? 0}deg` }] }} />
  );
}

/** Hindi only when the phone has a Hindi voice: another voice cannot read it. */
async function speak(en: string, hi: string, lang: GuideLang): Promise<void> {
  const voices = lang === 'hi' ? await Speech.getAvailableVoicesAsync().catch(() => []) : [];
  const hindi = voices.some((v) => v.language.toLowerCase().startsWith('hi'));
  await Speech.stop();
  Speech.speak(hindi ? hi : en, { language: hindi ? 'hi-IN' : 'en-IN' });
}

export function GuidanceView({
  route,
  label,
  target,
}: {
  route: ReturnType<typeof useRiderRoute>;
  label: string;
  target: NavTarget;
}) {
  useKeepAwake();
  const { progress, eta, rider, track, destination, failed, atStopM, setGuiding } = route;
  const [prefs, setPrefs] = useState<GuidePrefs | null>(null);
  const said = useRef<{ track: Track; last: Said } | null>(null);

  useEffect(() => {
    let live = true;
    void Promise.all([readCache<GuidePrefs>(PREFS_KEY), getTrainingLang()]).then(([c, lang]) => {
      if (live) setPrefs(c?.data ?? { muted: false, lang: lang === 'hi' ? 'hi' : 'en' }); // no Telugu voice yet
    });
    return () => {
      live = false;
      void Speech.stop();
    };
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setGuiding(false);
      return true;
    });
    return () => sub.remove();
  }, [setGuiding]);

  useEffect(() => {
    if (!progress?.step || !prefs) return;
    const next = whatToSay(said.current?.track === progress.track ? said.current.last : null, progress);
    if (!next) return;
    said.current = { track: progress.track, last: next };
    if (prefs.muted) return;
    const { step, toStepM } = progress;
    void speak(spokenText(step, toStepM, next.stage, 'en'), spokenText(step, toStepM, next.stage, 'hi'), prefs.lang).catch(() => {});
  }, [progress, prefs]);

  function change(patch: Partial<GuidePrefs>) {
    if (!prefs) return;
    const next = { ...prefs, ...patch };
    setPrefs(next);
    writeCache(PREFS_KEY, next);
    if (next.muted) void Speech.stop();
  }

  const lang = prefs?.lang ?? 'en';
  const muted = prefs?.muted ?? false;
  const step = progress?.step ?? null;
  const lost = !!progress && progress.offCount >= OFF_ROUTE_FIXES;

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.turn} accessibilityLiveRegion="polite">
        {step ? <StepIcon kind={step.kind} /> : null}
        <View style={styles.flex}>
          {step ? <Text style={styles.distance}>{distanceText(progress!.toStepM)}</Text> : null}
          <Text style={styles.stepText} numberOfLines={3}>
            {step ? stepText(step, lang) : 'Finding your position…'}
          </Text>
        </View>
      </View>
      {atStopM != null ? <AtStopNote metres={atStopM} /> : null}
      {rider && (rider.accuracy ?? 0) > USABLE_FIX_M ? (
        <Text style={styles.warning}>Weak GPS signal. Directions may be late.</Text>
      ) : lost ? (
        <Text style={styles.warning}>
          {failed ? 'You are off the route and there is no new one yet. Use Google Maps if you are not sure.' : 'You are off the route. Finding a new one…'}
        </Text>
      ) : null}

      <View style={styles.flex}>
        <DeliveryMap
          fullScreen
          rider={rider}
          found={destination ? { lat: destination.lat, lng: destination.lng, label } : null}
          line={track?.line}
        />
        <View style={styles.side}>
          <Pressable
            style={styles.sideBtn}
            onPress={() => change({ muted: !muted })}
            accessibilityRole="button"
            accessibilityLabel={muted ? 'Turn voice on' : 'Turn voice off'}
          >
            <Ionicons name={muted ? 'volume-mute' : 'volume-high'} size={26} color={muted ? colors.dangerText : colors.text} />
          </Pressable>
          <Pressable
            style={styles.sideBtn}
            onPress={() => change({ lang: lang === 'en' ? 'hi' : 'en' })}
            accessibilityRole="button"
            accessibilityLabel={lang === 'en' ? 'Change directions to Hindi' : 'Change directions to English'}
          >
            <Text style={styles.sideText}>{lang === 'en' ? 'हिं' : 'EN'}</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.bottom}>
        <View style={styles.bottomRow}>
          <Text style={styles.eta} numberOfLines={2}>
            {eta ? `${distanceText(eta.km * 1000)} · ${eta.min} min` : ''}
          </Text>
          {rider?.speedKph != null ? <Text style={styles.speed}>{Math.round(rider.speedKph)} km/h</Text> : null}
          <Pressable style={styles.stop} onPress={() => setGuiding(false)} accessibilityRole="button">
            <Text style={styles.stopText}>Close</Text>
          </Pressable>
        </View>
        <GoogleMapsButton target={target} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.card },
  flex: { flex: 1 },
  turn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 112,
    padding: spacing.md,
    backgroundColor: colors.ink,
  },
  distance: { fontSize: 38, fontWeight: font.weight.bold, color: colors.white },
  stepText: { fontSize: font.size.lg, fontWeight: font.weight.semibold, color: colors.white },
  warning: {
    padding: spacing.md,
    fontSize: font.size.md,
    fontWeight: font.weight.semibold,
    color: colors.text,
    backgroundColor: colors.warningSoft,
  },
  side: { position: 'absolute', right: spacing.sm, top: spacing.sm, gap: spacing.sm },
  sideBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sideText: { fontSize: font.size.lg, fontWeight: font.weight.bold, color: colors.text },
  bottom: { gap: spacing.sm, padding: spacing.md },
  bottomRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  eta: { flex: 1, fontSize: font.size.lg, fontWeight: font.weight.bold, color: colors.text },
  speed: { fontSize: font.size.lg, color: colors.text },
  stop: {
    minHeight: 52,
    minWidth: 96,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.text,
  },
  stopText: { fontSize: font.size.md, fontWeight: font.weight.bold, color: colors.text },
});
