/** Two sample orders as the kitchen screen shows them with the settings that are being changed. */
import { Text, useColorScheme, View } from 'react-native';
import type { KitchenSettings } from '@/lib/kitchen';
import { radius, space } from '@/lib/theme';

const SIZE = { S: 0.9, M: 1, L: 1.2, XL: 1.45 };
/** The kitchen screen has its own light and dark, whatever this phone uses. */
const LOOK = {
  light: { bg: '#f8f8f8', card: '#ffffff', text: '#18181b', muted: '#63636b', line: '#e4e4e7' },
  dark: { bg: '#111113', card: '#1c1c1f', text: '#fafafa', muted: '#a8a8b0', line: '#3a3a40' },
};
const RED = '#dc2626', YELLOW = '#f5b301';

export function KitchenPreview({ screen: s }: { screen: KitchenSettings['screen'] }) {
  const device = useColorScheme() === 'dark' ? 'dark' : 'light';
  const k = LOOK[s.theme === 'device' ? device : s.theme];
  const size = (n: number) => ({ fontSize: n * SIZE[s.textSize], lineHeight: n * 1.4 * SIZE[s.textSize] });
  const late = s.ageColours ? { min: s.yellowMin, colour: YELLOW } : { min: 26, colour: RED };
  const orders = [{ code: 'SAMPLE-1', min: 1, border: s.flashNew ? '#f23e5c' : k.line, late: false }, { code: 'SAMPLE-2', min: late.min, border: late.colour, late: true }];
  return (
    <View accessible accessibilityLabel="Sample of the kitchen screen" style={{ backgroundColor: k.bg, borderRadius: radius.md, padding: space.md, gap: space.md }}>
      {orders.map((o) => (
        <View key={o.code} style={{ backgroundColor: k.card, borderRadius: radius.md, borderWidth: o.border === k.line ? 1 : 3, borderColor: o.border, padding: space.md, gap: 4 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm }}>
            <Text style={[size(16), { fontWeight: '700', color: k.text, flexShrink: 1 }]}>{o.code}</Text>
            <Text style={[size(14), { fontWeight: '600', color: !o.late ? k.text : s.ageColours ? '#18181b' : k.text, backgroundColor: o.late && s.ageColours ? YELLOW : undefined, paddingHorizontal: 6, borderRadius: 4 }]}>{`${o.late ? '⚠ ' : ''}${Number.isNaN(o.min) ? '-' : o.min}m`}</Text>
          </View>
          {s.showCustomer && <Text style={[size(12), { color: k.muted }]}>Customer name</Text>}
          <Text style={[size(14), { color: k.text }]}>1 x Chicken Biryani (Full)</Text>
          <Text style={[size(14), { color: k.text }]}>2 x Paneer Tikka</Text>
        </View>
      ))}
    </View>
  );
}
