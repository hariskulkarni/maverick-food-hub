import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { FormSheet, Note, Segments } from '@/components/menu/parts';
import { useSteps } from '@/components/people/parts';
import { onQuickScroll, QUICK_SPACE } from '@/components/shell';
import { Badge, Button, Card, Chips, Empty, Field, Row, Screen, StatTile, Toggle, Txt } from '@/components/ui';
import { categoriesFor, categoryName, learnerName, LEARNERS, type Learner } from '@/lib/content-training';
import { useSession } from '@/lib/session';
import { send } from '@/lib/setup';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Item {
  id: string; title: string; summary: string | null; category: string; audience: Learner; durationMin: number; isRequired: boolean; isActive: boolean; blocksShift: boolean; version: number; lessonsCount: number; questionCount: number; hasHindi: boolean;
  completedCount: number; progressCount: number;
}

export default function TrainingModules() {
  const router = useRouter();
  const { c } = useTheme();
  const { me } = useSession();
  const read = !!me?.can.includes('cms:read');
  const edit = me?.role === 'SUPER_ADMIN';
  const load = useLoad<{ modules: Item[] }>(read ? '/api/platform/training-modules' : null);
  const gate = useLoad<{ shiftGate: boolean }>(read ? '/api/platform/training-modules/settings' : null);
  const steps = useSteps(gate.reload);
  const [who, setWho] = useState('ALL');
  const [live, setLive] = useState(false);
  const [adding, setAdding] = useState(false);
  if (!read) return <Screen title="Training" back><Note>You do not have access to this.</Note></Screen>;
  const all = load.data?.modules ?? [];
  const rows = all.filter((m) => (who === 'ALL' || m.audience === who) && (!live || m.isActive));
  const count = (f: (m: Item) => boolean) => all.filter(f).length;
  const setGate = async (on: boolean) => {
    if ((await steps.ask(on ? { title: 'Stop riders without this training?', body: 'A rider cannot go online before passing every required module that is marked for it. This starts at once.', yes: 'Stop them', danger: true }
      : { title: 'Let all riders go online?', body: 'Riders can go online without passing the training. This starts at once.', yes: 'Let them go online' })) === null) return;
    await steps.run('gate', () => send('/api/platform/training-modules/settings', { method: 'PUT', json: { shiftGate: on } }));
  };
  return (
    <Screen title="Training" back load={load} scroll={false} footer={edit ? <Button icon="add" title="Add a module" onPress={() => setAdding(true)} /> : undefined}
      top={<Chips value={who} onChange={setWho} items={[{ id: 'ALL', label: 'All', count: all.length }, ...LEARNERS.map((l) => ({ ...l, count: count((m) => m.audience === l.id) }))]} />}>
      <FlashList data={rows} keyExtractor={(m) => m.id} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={() => { load.refresh(); void gate.reload(); }} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={(
          <View style={{ gap: space.md, marginBottom: space.lg }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
              <StatTile label="Published" value={String(count((m) => m.isActive))} icon="school" />
              <StatTile label="Required" value={String(count((m) => m.isActive && m.isRequired))} icon="alert-circle" />
              <StatTile label="Certificates now" value={String(all.reduce((n, m) => n + m.completedCount, 0))} icon="ribbon" />
            </View>
            {me?.can.includes('riders:read') && <Card><Row icon="stats-chart" title="Who has finished" sub="Riders, kitchen staff and restaurant admins" onPress={() => router.push('/p/content/training/dashboard')} /></Card>}
            <Card>
              {gate.data ? <Toggle title="Riders need safety training to go online" sub={edit ? 'Counts for required modules marked “Needed to go online”.' : 'Only a super admin can change this.'} value={gate.data.shiftGate} disabled={!edit || !!steps.busy} onChange={(on) => void setGate(on)} />
                : <Txt v="small" color={gate.error ? 'danger' : 'muted'}>{gate.error ? gate.error.message : 'Loading'}</Txt>}
              <Toggle title="Only published modules" value={live} onChange={setLive} />
            </Card>
          </View>
        )}
        ListEmptyComponent={<Empty icon="school-outline" title="No modules here" />}
        renderItem={({ item: m }) => (
          <Card onPress={() => router.push(`/p/content/training/${m.id}`)} label={`${m.title}, ${m.isActive ? 'Published' : 'Draft'}`}>
            <Txt v="heading" translate="no">{m.title}</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Badge text={m.isActive ? 'Published' : 'Draft'} tone={m.isActive ? 'success' : 'neutral'} />
              <Badge text={learnerName(m.audience)} />
              {m.isRequired && <Badge text="Required" tone="warning" />}
              {m.blocksShift && <Badge text="Needed to go online" tone="danger" />}
              {m.hasHindi && <Badge text="Hindi" />}
            </View>
            <Txt v="small" color="muted">{categoryName(m.category)}</Txt>
            <Txt v="small" color="muted">{`${m.durationMin} min, ${m.lessonsCount} lessons, ${m.questionCount} questions, version ${m.version}`}</Txt>
            <Txt v="small" color="muted">{`${m.completedCount} certified of ${m.progressCount} who started`}</Txt>
          </Card>
        )} />
      {adding && <NewModule onClose={() => setAdding(false)} onMade={(id) => { setAdding(false); void load.reload(); router.push(`/p/content/training/${id}`); }} />}
    </Screen>
  );
}

function NewModule({ onClose, onMade }: { onClose: () => void; onMade: (id: string) => void }) {
  const [title, setTitle] = useState('');
  const [audience, setAudience] = useState<Learner>('RIDER');
  const steps = useSteps();
  const save = () => steps.run('new', async () => onMade((await send<{ module: { id: string } }>('/api/platform/training-modules', { json: { title: title.trim(), audience, category: categoriesFor(audience)[0] } })).module.id));
  return (
    <FormSheet open title="New module" save="Add it as a draft" dirty={!!title} busy={!!steps.busy} canSave={title.trim().length >= 2} onSave={() => void save()} onClose={onClose}>
      <Field label="Title" value={title} maxLength={160} autoFocus onChangeText={setTitle} />
      <Segments label="Who is it for?" value={audience} options={LEARNERS} onChange={setAudience} />
    </FormSheet>
  );
}
