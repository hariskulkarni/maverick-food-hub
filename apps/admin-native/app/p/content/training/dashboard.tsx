import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { Note } from '@/components/menu/parts';
import { useSteps } from '@/components/people/parts';
import { useExport } from '@/components/reports/export';
import { onQuickScroll, QUICK_SPACE } from '@/components/shell';
import { Badge, Button, Card, Chips, Empty, Screen, SearchField, Sheet, StatTile, Toggle, Txt } from '@/components/ui';
import { byNeed, CELL, learnerName, LEARNERS, type Report } from '@/lib/content-training';
import { day } from '@/lib/format';
import { useSession } from '@/lib/session';
import { send } from '@/lib/setup';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

const Gap = () => <View style={{ height: space.md }} />;

export default function TrainingDashboard() {
  const router = useRouter();
  const { c } = useTheme();
  const { me } = useSession();
  const read = !!me?.can.includes('riders:read');
  const [who, setWho] = useState('RIDER');
  const [side, setSide] = useState('people');
  const [q, setQ] = useState('');
  const [late, setLate] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const load = useLoad<Report>(read ? `/api/platform/training-modules/report?audience=${who}` : null);
  const steps = useSteps(load.reload);
  const files = useExport();
  if (!read) return <Screen title="Who has finished" back><Note>You do not have access to this.</Note></Screen>;
  const d = load.data;
  const find = q.trim().toLowerCase();
  const people = byNeed((d?.learners ?? []).filter((l) => (!late || l.overdue > 0) && (!find || `${l.name} ${l.phone ?? ''} ${l.restaurant ?? ''}`.toLowerCase().includes(find))));
  const person = d?.learners.find((l) => l.userId === open);
  const reset = async (moduleId: string, title: string) => {
    if ((await steps.ask({ title: `Let ${person!.name} try again?`, body: `The failed tries of ${title} are deleted, and the count starts again.`, yes: 'Delete the failed tries', danger: true })) === null) return;
    await steps.run(moduleId, async () => {
      const { removed } = await send<{ removed: number }>(`/api/platform/training-modules/${moduleId}/reset-attempts`, { json: { userId: person!.userId } });
      steps.toast(removed ? 'The person can try again' : 'There were no failed tries');
    });
  };
  const head = d && (
    <View style={{ gap: space.md, marginBottom: space.lg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
        <StatTile label="Learners" value={String(d.learners.length)} icon="people" />
        <StatTile label="All required done" value={String(d.learners.filter((l) => l.requiredTotal > 0 && l.requiredCertified === l.requiredTotal).length)} icon="checkmark-circle" tone="success" />
        <StatTile label="Late" value={String(d.learners.filter((l) => l.overdue > 0).length)} icon="time" tone={d.learners.some((l) => l.overdue > 0) ? 'danger' : undefined} />
      </View>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        {(['csv', 'xlsx'] as const).map((f) => <Button key={f} small kind="outline" icon="download-outline" title={f === 'csv' ? 'CSV' : 'Excel'} style={{ flex: 1, minHeight: 48 }} busy={files.busy === `training-${who.toLowerCase()}.${f}`} disabled={!!files.busy} onPress={() => void files.get(`/api/platform/training-modules/report?audience=${who}&format=${f}`, `training-${who.toLowerCase()}.${f}`)} />)}
      </View>
      {side === 'people' && <><SearchField value={q} onChangeText={setQ} placeholder="Name, phone or restaurant" /><Toggle title="Only who is late" value={late} onChange={setLate} /></>}
    </View>
  );
  const shared = {
    onScroll: onQuickScroll, keyboardShouldPersistTaps: 'handled' as const, contentContainerStyle: { padding: space.lg, paddingBottom: QUICK_SPACE }, ListHeaderComponent: head || null,
    refreshControl: <RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />,
  };
  return (
    <Screen title="Who has finished" back load={load} scroll={false}
      top={<><Chips value={who} onChange={(v) => { setWho(v); setOpen(null); }} items={[...LEARNERS, { id: 'ALL', label: 'Everyone' }]} /><Chips value={side} onChange={setSide} items={[{ id: 'people', label: 'People' }, { id: 'modules', label: 'Modules' }]} /></>}>
      {side === 'people' ? (
        <FlashList key="people" {...shared} data={people} keyExtractor={(l) => l.userId} ItemSeparatorComponent={Gap} ListEmptyComponent={<Empty icon="people-outline" title="Nobody matches" />}
          renderItem={({ item: l }) => (
            <Card onPress={() => setOpen(l.userId)} label={`${l.name}, ${l.requiredCertified} / ${l.requiredTotal}`}>
              <Txt v="heading" translate="no">{l.name}</Txt>
              <Txt v="small" color="muted" translate="no">{[l.phone, l.restaurant].filter(Boolean).join(' · ')}</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                <Badge text={learnerName(l.audience)} />
                <Badge text={`${l.requiredCertified} of ${l.requiredTotal} required done`} tone={l.requiredTotal > 0 && l.requiredCertified === l.requiredTotal ? 'success' : 'neutral'} />
                {l.overdue > 0 && <Badge text={`${l.overdue} late`} tone="danger" icon="time" />}
              </View>
            </Card>
          )} />
      ) : (
        <FlashList key="modules" {...shared} data={d?.modules ?? []} keyExtractor={(m) => m.id} ItemSeparatorComponent={Gap} ListEmptyComponent={<Empty icon="school-outline" title="No published modules here" />}
          renderItem={({ item: m }) => (
            <Card onPress={() => router.push(`/p/content/training/${m.id}`)} label={m.title}>
              <Txt v="heading" translate="no">{m.title}</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}><Badge text={learnerName(m.audience)} />{m.isRequired && <Badge text="Required" tone="warning" />}{m.overdue > 0 && <Badge text={`${m.overdue} late`} tone="danger" icon="time" />}</View>
              <Txt num>{`${m.certified} of ${m.learners} certified`}</Txt>
              <Txt v="small" color="muted" num>{m.passRatePct === null ? 'No tries yet' : `${m.passRatePct}% of ${m.attempts} tries passed, average ${m.avgScorePct ?? 0}%`}</Txt>
            </Card>
          )} />
      )}
      <Sheet open={!!person} onClose={() => setOpen(null)} title={person?.name ?? ''} busy={!!steps.busy}>
        {person && d?.modules.map((m) => {
          const cell = person.cells[m.id];
          if (!cell || cell.state === 'NOT_ASSIGNED') return null;
          return (
            <Card key={m.id}>
              <Txt v="strong" translate="no">{m.title}</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}><Badge text={CELL[cell.state].label} tone={CELL[cell.state].tone} />{cell.overdue && <Badge text="Late" tone="danger" icon="time" />}</View>
              <Txt v="small" color="muted">{cell.bestScorePct === null ? `${cell.attempts} tries` : `${cell.attempts} tries, best ${cell.bestScorePct}%`}</Txt>
              {cell.certifiedAt ? <Txt v="small" color="muted">{`Certified on ${day(cell.certifiedAt)}`}</Txt> : null}
              {me?.role === 'SUPER_ADMIN' && cell.attempts > 0 && cell.state !== 'CERTIFIED' && <Button small kind="outline" icon="refresh" title="Let them try again" style={{ minHeight: 48 }} busy={steps.busy === m.id} disabled={!!steps.busy} onPress={() => void reset(m.id, m.title)} />}
            </Card>
          );
        })}
      </Sheet>
      {files.sheet}
    </Screen>
  );
}
