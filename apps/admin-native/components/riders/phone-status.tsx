/** The rider's phone in words, for platform staff: what is wrong, what to do, and what the phone reported. */
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Card, Txt } from '@/components/ui';
import { ageText, type ListRider } from '@/lib/map-core';
import { deviceFacts } from '@/lib/map-device';
import { space, useTheme } from '@/lib/theme';

export function PhoneStatus({ rider: { device, reason }, now }: { rider: ListRider; now: number }) {
  const { c } = useTheme();
  return (
    <>
      {reason && <Card tone="warning"><Txt v="strong">{reason.text}</Txt><Txt>{reason.action}</Txt></Card>}
      <Card>
        <Txt v="heading" accessibilityRole="header">Phone status</Txt>
        {device ? deviceFacts(device).map((f) => (
          <View key={f.label} accessible style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: space.sm, minHeight: 28 }}>
            <Txt color="muted">{f.label}</Txt>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, flexShrink: 1 }}>
              {f.bad && <Ionicons name="alert-circle" size={16} color={c.danger} accessibilityLabel="Needs a look" />}
              <Txt v="strong" num color={f.bad ? 'danger' : 'text'} translate={f.raw ? 'no' : undefined} style={{ flexShrink: 1 }}>{f.value}</Txt>
            </View>
          </View>
        )) : <Txt color="muted">The app has not sent a phone status yet.</Txt>}
        {device && <Txt v="small" color="muted">{`The phone reported this ${ageText(device.at, now)}`}</Txt>}
      </Card>
    </>
  );
}
