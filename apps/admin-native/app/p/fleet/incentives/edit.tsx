import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { NUMBERS, useRun, WhenField } from '@/components/fleet/parts';
import { Segments, useUnsaved } from '@/components/menu/parts';
import { Button, Empty, Field, Screen, Toggle, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { confirmOwner } from '@/lib/app-lock';
import { numberProblem, whenIso, whenOf } from '@/lib/fleet';
import { money } from '@/lib/format';
import { newId } from '@/lib/phone-order';
import { useLoad } from '@/lib/use-load';
import type { Incentive } from './index';

export default function EditIncentive() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const load = useLoad<{ incentives: Incentive[] }>(id ? '/api/platform/rider-incentives' : null);
  const row = load.data?.incentives.find((i) => i.id === id);
  if (!id) return <Form />;
  if (row) return <Form row={row} />;
  return <Screen back title="Bonus target" load={load}><Empty icon="trophy-outline" title="This bonus target no longer exists" /></Screen>;
}

function Form({ row }: { row?: Incentive }) {
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const { busy, run } = useRun();
  const [requestId] = useState(newId);
  // The first answer of the server: a reload while typing must not change what "unsaved" means.
  const [first] = useState(() => ({
    title: row?.title ?? '', description: row?.description ?? '', period: row?.period ?? ('DAILY' as Incentive['period']), target: String(row?.targetDeliveries ?? 10), bonus: String(row?.bonusAmount ?? 100),
    starts: whenOf(row?.startsAt), ends: whenOf(row?.endsAt), isActive: row?.isActive ?? true,
  }));
  const [f, setF] = useState(first);
  const set = (change: Partial<typeof f>) => setF((x) => ({ ...x, ...change }));
  const dirty = JSON.stringify(f) !== JSON.stringify(first);
  const leave = useUnsaved(dirty && !busy);
  const startsAt = whenIso(f.starts);
  const endsAt = whenIso(f.ends);
  const wrong = { target: numberProblem(f.target, 1, 1000, true), bonus: numberProblem(f.bonus, 0, 100_000) };
  const order = startsAt && endsAt && endsAt <= startsAt ? 'The end must be after the start.' : null;
  const ready = f.title.trim().length >= 2 && !wrong.target && !wrong.bonus && startsAt !== undefined && endsAt !== undefined && !order;

  const save = async () => {
    const target = Number(f.target), bonusAmount = Number(f.bonus);
    if (f.isActive && (await ask({ title: row ? 'Save this bonus target?' : 'Make this bonus target?', body: `Every rider who reaches ${target} deliveries earns ${money(bonusAmount)}.`, yes: 'Save' })) === null) return;
    const no = await confirmOwner('Change a rider bonus');
    if (no !== null) { if (no) toast(no, 'danger'); return; }
    const json = { title: f.title.trim(), description: f.description.trim() || null, period: f.period, targetDeliveries: target, bonusAmount, startsAt, endsAt, isActive: f.isActive };
    const ok = await run('save', async () => { await api(row ? `/api/platform/rider-incentives/${row.id}` : '/api/platform/rider-incentives', { method: row ? 'PATCH' : 'POST', json: row ? json : { ...json, requestId } }); return 'Saved'; });
    if (ok) leave(() => router.back());
  };

  return (
    <Screen back title={row ? 'Edit bonus target' : 'New bonus target'} footer={<Button title="Save" busy={!!busy} disabled={!ready || !dirty} onPress={() => void save()} />}>
      <Field label="Name" value={f.title} onChangeText={(title) => set({ title })} maxLength={120} hint="Riders see this. At least 2 letters." />
      <Field label="Description" value={f.description} onChangeText={(description) => set({ description })} maxLength={500} multiline />
      <Segments label="Counted each" value={f.period} options={[{ id: 'DAILY', label: 'Day' }, { id: 'WEEKLY', label: 'Week' }]} onChange={(period) => set({ period })} />
      <Field label="Deliveries to reach" value={f.target} onChangeText={(target) => set({ target })} error={wrong.target} {...NUMBERS} keyboardType="number-pad" />
      <Field label="Bonus (₹)" value={f.bonus} onChangeText={(bonus) => set({ bonus })} error={wrong.bonus} {...NUMBERS} />
      <WhenField label="Starts" hint="Empty: now." value={f.starts} onChange={(starts) => set({ starts })} />
      <WhenField label="Ends" hint="Empty: no end." value={f.ends} onChange={(ends) => set({ ends })} />
      {order && <Txt color="danger" accessibilityLiveRegion="polite">{order}</Txt>}
      <Toggle title="On" sub="Riders can earn this bonus." value={f.isActive} onChange={(isActive) => set({ isActive })} />
    </Screen>
  );
}
