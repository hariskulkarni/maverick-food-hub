/** Save the map round the rider on the phone, for places with a weak signal. */
import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, font, radius, spacing } from '../lib/theme';
import type { LatLng } from '../lib/geo';
import { SAVE_RADIUS_KM } from '../lib/map-core';
import { deleteSavedArea, liveTiles, saveArea, savedArea } from '../lib/offline-map';
import { savedAgo } from '../lib/training-cache';

export function OfflineMapCard({ rider }: { rider: LatLng | null }) {
  const [savedAt, setSavedAt] = useState<number | null>(null);
  /** The map was updated after the area was saved, so the saved one is no longer used with a signal. */
  const [old, setOld] = useState(false);
  const [percent, setPercent] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function refresh() {
    const area = await savedArea();
    setSavedAt(area?.savedAt ?? null);
    setOld(false);
    if (area) setOld((await liveTiles().catch(() => area.tiles))[0] !== area.tiles[0]);
  }
  useEffect(() => {
    void refresh();
  }, []);

  async function save() {
    if (!rider || percent != null) return;
    setMessage(null);
    setPercent(0);
    try {
      await saveArea(rider, setPercent);
      await refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not save the map. Please try again.');
    } finally {
      setPercent(null);
    }
  }

  function remove() {
    Alert.alert('Delete the saved map?', 'You can save it again on Wi-Fi.', [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          deleteSavedArea().then(refresh, () => setMessage('Could not delete the map. Please try again.'));
        },
      },
    ]);
  }

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Map without a signal</Text>
      <Text style={styles.body}>
        {savedAt
          ? `Saved ${savedAgo(savedAt)}.${old ? ' There is a newer map: save it again.' : ''}`
          : `Save the map ${SAVE_RADIUS_KM} km around you. Wi-Fi only, at most 50 MB.`}
      </Text>
      {message ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
      <View style={styles.row}>
        <Pressable
          style={[styles.button, (!rider || percent != null) && styles.off]}
          onPress={() => void save()}
          disabled={!rider || percent != null}
          accessibilityRole="button"
        >
          <Ionicons name="download-outline" size={20} color={colors.onPrimarySoft} />
          <Text style={styles.buttonText}>
            {percent != null ? `Saving on Wi-Fi: ${percent}%` : savedAt ? 'Save again here' : 'Save this area'}
          </Text>
        </Pressable>
        {savedAt && percent == null ? (
          <Pressable style={styles.delete} onPress={remove} accessibilityRole="button" accessibilityLabel="Delete the saved map">
            <Ionicons name="trash-outline" size={20} color={colors.dangerText} />
          </Pressable>
        ) : null}
      </View>
      {!rider ? <Text style={styles.body}>Turn on location to save the map around you.</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
    marginTop: spacing.lg,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  title: { fontSize: font.size.md, fontWeight: font.weight.bold, color: colors.text },
  body: { fontSize: font.size.sm, color: colors.text },
  error: { fontSize: font.size.sm, color: colors.dangerText },
  row: { flexDirection: 'row', gap: spacing.sm },
  button: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  buttonText: { fontSize: font.size.md, fontWeight: font.weight.semibold, color: colors.onPrimarySoft },
  off: { opacity: 0.5 },
  delete: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
