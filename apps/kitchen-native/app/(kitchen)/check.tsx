import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { TestButtons } from '@/components/alarm/test-buttons';
import { useRepair } from '@/components/shell/frame';
import { Button, Card, Note, Screen, Txt } from '@/components/ui';
import { PROBLEM } from '@/lib/alarm-words';
import { space, useTheme } from '@/lib/theme';
import * as alarm from '@/modules/kitchen-alarm';

export default function AlarmCheck() {
  const { c } = useTheme();
  const repair = useRepair();
  const { available, problems } = alarm.useAlarmState();
  return (
    <Screen title="Alarm check" sub="Do this once for a new tablet, and after every Android update." back>
      {!available ? <Note tone="danger">This version of the app has no alarm. Orders do not ring here.</Note>
        : problems.length === 0 ? <Note tone="info">Everything is right. Now let it ring: it must be heard everywhere in the kitchen.</Note>
        : <Note tone="danger">{`Problems found: ${problems.length}`}</Note>}
      <Card><TestButtons /></Card>
      {available && (
        <Card>
          {alarm.PROBLEMS.map((p) => {
            const bad = problems.includes(p);
            return (
              <View key={p} style={{ minHeight: 60, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, paddingVertical: space.xs }}>
                <Ionicons name={bad ? 'close-circle' : 'checkmark-circle'} size={32} color={bad ? c.danger : c.success} accessibilityLabel={bad ? 'Problem' : 'Good'} />
                <Txt v={bad ? 'strong' : 'body'} color={bad ? 'danger' : 'text'} style={{ flexGrow: 1, flexShrink: 1, flexBasis: 200 }}>{bad ? PROBLEM[p].bad : PROBLEM[p].good}</Txt>
                {bad && <Button kind="danger" title={PROBLEM[p].fix} onPress={() => repair(p)} />}
              </View>
            );
          })}
        </Card>
      )}
    </Screen>
  );
}
