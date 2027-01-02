/**
 * Find a place on the rider's maps: type or paste an address, a map link, a plus
 * code or coordinates. The server reads and searches it (POST
 * /api/rider/places/resolve); this shows the answer with the way there and Share.
 */
import { useRef, useState } from 'react';
import { View, Text, TextInput, Pressable, ActivityIndicator, Share, Alert, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing, font } from '../lib/theme';
import { ApiError } from '../lib/api';
import { dispatch, type FoundPlace } from '../lib/api-dispatch';
import { haversineKm, type LatLng } from '../lib/geo';
import { openNavigation, placeUrl } from '../lib/maps-nav';

/** Text that grows by this much in one go was pasted, so search at once. */
const PASTE_LENGTH = 15;

export function PlaceSearch({
  place,
  onPlace,
  rider,
  onRoute,
}: {
  place: FoundPlace | null;
  onPlace: (place: FoundPlace | null) => void;
  rider: LatLng | null;
  /** Show the way to the found place on the map. */
  onRoute?: () => void;
}) {
  const [text, setText] = useState('');
  const [choices, setChoices] = useState<FoundPlace[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // Only the newest search may change the screen.
  const latest = useRef(0);

  function reset() {
    latest.current += 1;
    setLoading(false);
    setChoices([]);
    setMessage(null);
    onPlace(null);
  }

  function pick(p: FoundPlace) {
    setChoices([]);
    setText(p.label);
    onPlace(p);
  }

  async function search(value: string) {
    reset();
    if (!value.trim()) return;
    const mine = latest.current;
    setLoading(true);
    try {
      const res = await dispatch.findPlace(value, rider ?? undefined);
      if (mine !== latest.current) return;
      setMessage(res.message);
      if (res.places.length === 1) pick(res.places[0]);
      else setChoices(res.places);
    } catch (e) {
      if (mine === latest.current) setMessage(e instanceof ApiError ? e.message : 'Could not search. Please try again.');
    } finally {
      if (mine === latest.current) setLoading(false);
    }
  }

  function onChangeText(next: string) {
    const pasted = next.length - text.length >= PASTE_LENGTH;
    setText(next);
    if (pasted) void search(next);
    else reset();
  }

  async function navigate(p: FoundPlace) {
    if (!(await openNavigation(p))) Alert.alert('Could not open maps', 'Please install Google Maps and try again.');
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <TextInput
          style={styles.input}
          value={text}
          onChangeText={onChangeText}
          onSubmitEditing={() => void search(text)}
          placeholder="Paste an address or map link"
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Find a place. Type or paste an address, map link or coordinates"
          returnKeyType="search"
          autoCorrect={false}
          maxLength={2000}
        />
        {text || place ? (
          <Pressable
            style={styles.iconBtn}
            onPress={() => {
              setText('');
              reset();
            }}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
          >
            <Ionicons name="close" size={20} color={colors.textMuted} />
          </Pressable>
        ) : null}
        <Pressable
          style={styles.iconBtn}
          onPress={() => void search(text)}
          disabled={loading}
          accessibilityRole="button"
          accessibilityLabel="Search"
        >
          {loading ? (
            <ActivityIndicator size="small" color={colors.primaryText} />
          ) : (
            <Ionicons name="search" size={20} color={colors.primaryText} />
          )}
        </Pressable>
      </View>

      {!text && !place ? <Text style={styles.message}>Or press and hold a point on the map.</Text> : null}

      {message ? (
        <Text style={styles.message} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}

      {choices.map((p, i) => (
        <Pressable
          key={`${p.lat},${p.lng},${i}`}
          style={({ pressed }) => [styles.choice, pressed && styles.pressed]}
          onPress={() => pick(p)}
          accessibilityRole="button"
        >
          <Ionicons name="location-outline" size={18} color={colors.textMuted} />
          <Text style={styles.choiceText}>{p.label}</Text>
        </Pressable>
      ))}

      {place ? (
        <View style={styles.card}>
          <Text style={styles.label} selectable>{place.label}</Text>
          {rider ? (
            <Text style={styles.message}>{haversineKm(rider, place).toFixed(1)} km from you in a straight line</Text>
          ) : null}
          {onRoute ? (
            <Pressable style={styles.shareBtn} onPress={onRoute} accessibilityRole="button">
              <Ionicons name="map-outline" size={18} color={colors.primaryText} />
              <Text style={styles.shareText}>Show the way on this map</Text>
            </Pressable>
          ) : null}
          <View style={styles.actions}>
            <Pressable style={styles.navBtn} onPress={() => void navigate(place)} accessibilityRole="button">
              <Ionicons name="navigate" size={18} color={colors.white} />
              <Text style={styles.navText}>Google Maps</Text>
            </Pressable>
            <Pressable
              style={styles.shareBtn}
              onPress={() => {
                Share.share({ message: `${place.label}\n${placeUrl(place)}` }).catch(() => {});
              }}
              accessibilityRole="button"
            >
              <Ionicons name="share-social-outline" size={18} color={colors.primaryText} />
              <Text style={styles.shareText}>Share</Text>
            </Pressable>
          </View>
          <Text style={styles.credit}>Search data © OpenStreetMap contributors</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.md, gap: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  input: { flex: 1, minHeight: 48, paddingHorizontal: spacing.md, fontSize: font.size.sm, color: colors.text },
  iconBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  message: { fontSize: font.size.sm, color: colors.textMuted },
  credit: { fontSize: font.size.xs, color: colors.textMuted },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pressed: { backgroundColor: colors.primarySoft },
  choiceText: { flex: 1, fontSize: font.size.sm, color: colors.text },
  card: {
    gap: spacing.sm,
    padding: spacing.md,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  label: { fontSize: font.size.md, fontWeight: font.weight.semibold, color: colors.text },
  actions: { flexDirection: 'row', gap: spacing.sm },
  navBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: 48,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  navText: {
    fontSize: font.size.md, fontWeight: font.weight.bold, color: colors.white },
  shareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  shareText: { color: colors.primaryText, fontSize: font.size.md, fontWeight: font.weight.semibold },
});
