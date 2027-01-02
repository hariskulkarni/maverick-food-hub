/** English / తెలుగు: on the sign-in screen and in Profile. */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { APP_LANGS, setLang, useLang } from '../lib/i18n';
import { colors, font, radius, spacing } from '../lib/theme';
import { setTrainingLang } from '../lib/training-cache';

export function LanguageSwitch() {
  const lang = useLang();
  return (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel="Language">
      {APP_LANGS.map(({ code, name }) => (
        <Pressable
          key={code}
          onPress={() => {
            if (code === lang) return;
            setTrainingLang(code);
            setLang(code);
          }}
          style={[styles.chip, code === lang && styles.chipOn]}
          accessibilityRole="radio"
          accessibilityState={{ checked: code === lang }}
        >
          <Text translate="no" style={[styles.text, code === lang && styles.textOn]}>{name}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm },
  chip: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  chipOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  text: { fontSize: font.size.md, color: colors.textMuted },
  textOn: { color: colors.primaryText, fontWeight: font.weight.bold },
});
