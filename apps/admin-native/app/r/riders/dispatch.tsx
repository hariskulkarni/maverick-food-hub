import { useState } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button, Field, Screen, Tap, Txt, useFeedback } from '@/components/ui';
import { MODES } from '@/components/riders/modes';
import { saidBy } from '@/components/riders/parts';
import { api } from '@/lib/api';
import type { Roster } from '@/lib/map-data';
import { radius, space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

type Dispatch = Roster['dispatch'];

export default function DispatchMode() {
  const { c } = useTheme();
  const { toast } = useFeedback();
  const load = useLoad<Dispatch>('/api/admin/dispatch-mode');
  const [mode, setMode] = useState<Dispatch['riderDispatchMode'] | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const d = load.data;
  const chosen = mode ?? d?.riderDispatchMode;
  const minutes = typed ?? String(d?.fleetFallbackMinutes ?? '');
  const first = chosen === 'DEDICATED_FIRST';
  const bad = first && !(/^\d+$/.test(minutes) && Number(minutes) >= 1 && Number(minutes) <= 120);
  const changed = !!d && (chosen !== d.riderDispatchMode || (first && Number(minutes) !== d.fleetFallbackMinutes));

  const save = async () => {
    setBusy(true);
    try {
      await api('/api/admin/dispatch-mode', { method: 'PATCH', json: { riderDispatchMode: chosen, ...(first ? { fleetFallbackMinutes: Number(minutes) } : {}) } });
      await load.reload();
      setMode(null);
      setTyped(null);
      toast('Saved');
    } catch (e) { toast(saidBy(e), 'danger'); }
    setBusy(false);
  };

  return (
    <Screen back title="How orders find a rider" load={load} footer={<Button title="Save" icon="checkmark" busy={busy} disabled={!changed || bad} onPress={() => void save()} />}>
      {MODES.map((m) => {
        const on = m.id === chosen;
        return (
          <Tap key={m.id} feel="select" accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setMode(m.id)}
            style={{ flexDirection: 'row', gap: space.md, padding: space.lg, borderRadius: radius.lg, borderWidth: on ? 2 : 1, borderColor: on ? c.primary : c.border, backgroundColor: on ? c.primarySoft : c.card }}>
            <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={22} color={on ? c.primary : c.muted} />
            <View style={{ flex: 1, gap: 2 }}><Txt v="strong">{m.title}</Txt><Txt color="muted">{m.body}</Txt></View>
          </Tap>
        );
      })}
      {first && <Field label="Minutes to wait for your own riders" value={minutes} onChangeText={setTyped} keyboardType="number-pad" maxLength={3} error={bad ? 'Enter 1 to 120 minutes.' : null} />}
    </Screen>
  );
}
