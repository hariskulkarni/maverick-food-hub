/** Rings exactly as a real order would, on purpose loud and over the lock screen. */
import { View } from 'react-native';
import { Button, useFeedback } from '@/components/ui';
import { space } from '@/lib/theme';
import * as alarm from '@/modules/kitchen-alarm';

export function TestButtons() {
  const { toast } = useFeedback();
  const { test, available } = alarm.useAlarmState();
  if (test) return <Button main kind="danger" icon="stop" title="Stop the test" onPress={() => alarm.stopSound()} />;
  return (
    <View style={{ gap: space.sm }}>
      <Button main icon="notifications" title="Ring now" disabled={!available} onPress={() => alarm.test('newOrder')} />
      <Button main kind="soft" icon="timer" title="Ring in 10 seconds" disabled={!available} onPress={() => { alarm.test('newOrder', 10); toast('Switch the screen off now. In 10 seconds it must wake and ring.', 'info'); }} />
    </View>
  );
}
