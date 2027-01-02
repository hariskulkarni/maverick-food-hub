/**
 * Help to find the door: the plus code of the customer's pin, street photos, and the
 * written address in Google Maps for when the pin is in the wrong place.
 */
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, font, radius, spacing } from '../lib/theme';
import { plusCode } from '../lib/map-core';
import { openNavigation, streetViewUrl } from '../lib/maps-nav';

const failed = () => Alert.alert('Could not open maps', 'Install Google Maps or another maps app and try again.');

export function DropTools({ address, pin }: { address: string; pin: { lat?: number | null; lng?: number | null } }) {
  const at = pin.lat != null && pin.lng != null ? { lat: pin.lat, lng: pin.lng } : null;
  return (
    <View style={styles.wrap}>
      {at ? (
        <View style={styles.row}>
          <Text style={styles.note}>Plus code</Text>
          <Text style={styles.code} selectable>
            {plusCode(at)}
          </Text>
        </View>
      ) : null}
      <Text style={styles.note}>Press and hold the address or the code to copy it.</Text>
      <View style={styles.row}>
        {at ? (
          <Pressable
            style={styles.button}
            onPress={() => {
              Linking.openURL(streetViewUrl(at)).catch(failed);
            }}
            accessibilityRole="button"
            accessibilityHint="Opens street photos in Google Maps"
          >
            <Ionicons name="eye-outline" size={18} color={colors.onPrimarySoft} />
            <Text style={styles.buttonText}>Street photos</Text>
          </Pressable>
        ) : null}
        <Pressable
          style={styles.button}
          onPress={() => {
            void openNavigation({ label: address }).then((ok) => {
              if (!ok) failed();
            });
          }}
          accessibilityRole="button"
          accessibilityHint="Opens Google Maps with the written address, not the pin"
        >
          <Ionicons name="search-outline" size={18} color={colors.onPrimarySoft} />
          <Text style={styles.buttonText}>Pin wrong? Use the address</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm, marginTop: spacing.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  note: { fontSize: font.size.sm, color: colors.textMuted },
  code: { fontSize: font.size.md, fontWeight: font.weight.semibold, color: colors.text },
  button: {
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  buttonText: { flexShrink: 1, fontSize: font.size.sm, fontWeight: font.weight.semibold, color: colors.onPrimarySoft },
});
