import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Button, Card, Screen, Toggle, Txt, useFeedback } from '@/components/ui';
import { TimeField } from '@/components/menu/parts';
import { useEdit, useSave } from '@/components/settings/form';
import { api } from '@/lib/api';
import { DAYS } from '@/lib/menu-rules';
import { badDay, dayText, nextDay, weekOf, WEEK_PRESETS, type Day } from '@/lib/settings-rules';
import { useBranch } from '@/lib/settings';
import { space } from '@/lib/theme';

export default function BranchHours() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { load, branch } = useBranch(id);
  const { toast } = useFeedback();
  const { v, dirty, set } = useEdit(branch && { week: weekOf(branch.hours) });
  const { busy, save } = useSave(dirty);
  const week = v?.week ?? [];
  const change = (d: Day, patch: Partial<Day>) => set({ week: week.map((x) => (x.dayOfWeek === d.dayOfWeek ? { ...x, ...patch } : x)) });
  const bad = badDay(week);

  return (
    <Screen title="Opening hours" back load={load}
      footer={<>
        {bad && <Txt v="small" color="danger">{`${DAYS[bad.dayOfWeek]}: opening and closing time cannot be the same. Switch the day off if you are closed.`}</Txt>}
        <Button title="Save hours" busy={busy} disabled={!dirty || !!bad} onPress={() => void save(() => api(`/api/admin/settings/branch/${id}`, { method: 'PATCH', json: { hours: week } }), 'Opening hours saved')} />
      </>}>
      {branch && (
        <>
          <Txt v="heading" translate="no">{branch.name}</Txt>
          <Txt v="small" color="muted">Start from</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {WEEK_PRESETS.map((p) => <Button key={p.name} small kind="outline" title={p.name} style={{ minHeight: 48 }} onPress={() => { set({ week: p.week }); toast('Loaded. Check the hours, then save.', 'info'); }} />)}
          </View>
          {week.map((d) => (
            <Card key={d.dayOfWeek}>
              <Toggle title={DAYS[d.dayOfWeek]} sub={dayText(d)} value={!d.closed} onChange={(on) => change(d, { closed: !on })} />
              {!d.closed && (
                <>
                  <View style={{ flexDirection: 'row', gap: space.md }}>
                    <TimeField label="Opens" value={d.openMin} onChange={(openMin) => change(d, { openMin })} />
                    <TimeField label="Closes" end value={d.closeMin} onChange={(closeMin) => change(d, { closeMin })} />
                  </View>
                  {nextDay(d) && <Txt v="small" color="muted">Closes after midnight, on the next day.</Txt>}
                  <Button small kind="plain" icon="copy-outline" title="Use these hours on all 7 days" style={{ minHeight: 48 }} onPress={() => { set({ week: week.map((x) => ({ ...d, dayOfWeek: x.dayOfWeek })) }); toast('Copied to all 7 days'); }} />
                </>
              )}
            </Card>
          ))}
        </>
      )}
    </Screen>
  );
}
