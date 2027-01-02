import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Badge, Button, Card, Row, Screen, Txt, useFeedback } from '@/components/ui';
import { Note } from '@/components/menu/parts';
import { CHECK_ICON, SETUP, useSetup, type StepKey } from '@/components/settings/setup';
import { api } from '@/lib/api';
import { saidBy } from '@/lib/menu';

const STATE = { done: { text: 'Done', tone: 'success', icon: 'checkmark-circle' }, skipped: { text: 'Later', tone: 'neutral', icon: 'time-outline' }, todo: { text: 'To do', tone: 'warning', icon: 'ellipse-outline' } } as const;

export default function SetupGuide() {
  const load = useSetup();
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const d = load.data;
  const { reload } = load;
  const open = (step: StepKey) => router.push(`/r/settings/setup-step?step=${step}` as never);
  const live = d?.restaurant.status === 'ACTIVE';
  const finished = live && !!d?.progress.completedAt;
  const missing = d?.readiness.checks.filter((c) => !c.ok) ?? [];

  async function run(work: () => Promise<unknown>, said: string) {
    setBusy(true);
    try { await work(); toast(said); } catch (e) { toast(saidBy(e), 'danger'); } finally { await reload(); setBusy(false); }
  }
  async function goLive() {
    if (!d || (await ask({ title: live ? 'Finish the setup?' : `Open ${d.restaurant.name} to customers?`, body: live ? 'Customers can already see your restaurant.' : 'Customers can see your page and order from now on.', yes: live ? 'Finish' : 'Go live', no: 'Not now' })) === null) return;
    await run(() => api(`${SETUP}/go-live`, { json: {} }), 'You are live');
  }

  return (
    <Screen title="Setup guide" back load={load} footer={d && !finished && <Button icon="rocket-outline" title={d.readiness.ready ? (live ? 'Finish the setup' : 'Go live') : d.readiness.requiredFailing === 1 ? '1 thing left before you can go live' : `${d.readiness.requiredFailing} things left before you can go live`} busy={busy} disabled={!d.readiness.ready} onPress={() => void goLive()} />}>
      {d && (
        <>
          {finished ? <Note tone="info">You are live and take orders. You can change every step at any time.</Note>
            : <Txt color="muted">{live ? 'Customers can already see your restaurant. Finish the setup soon.' : 'Customers cannot see your restaurant yet. It opens when you press Go live.'}</Txt>}
          <Txt v="strong">{`${d.progress.percent}% done`}</Txt>
          <Card>
            {d.stepList.filter((s) => s.key !== 'golive').map((s) => <Row key={s.key} title={s.title} sub={s.summary} right={<Badge {...STATE[d.progress.steps[s.key]]} />} onPress={() => open(s.key)} />)}
          </Card>
          <Card>
            <Txt v="heading">What is still missing</Txt>
            {missing.length ? missing.map((c) => <Row key={c.key} {...CHECK_ICON(c)} title={c.label} sub={`${c.required ? 'Needed' : 'Good to have'}: ${c.detail}`} onPress={() => open(c.step)} />) : <Txt color="muted">Nothing. Everything was checked.</Txt>}
            <Button kind="plain" icon="refresh" title="Check again" busy={load.refreshing} onPress={load.refresh} />
          </Card>
          {finished && !d.progress.dismissedAt && <Button kind="plain" title="Hide the setup list on the website's home page" busy={busy} onPress={() => void run(() => api(`${SETUP}/dismiss`, { json: {} }), 'The list is hidden')} />}
        </>
      )}
    </Screen>
  );
}
