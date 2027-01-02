import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Line, useAct, useSuperAdmin } from '@/components/platform-money';
import { Badge, Button, Card, Empty, Field, Screen, Txt } from '@/components/ui';
import { dayClock } from '@/lib/format';
import { COD, codActions, codBody, codSettled, readRupees, rupees, type CodAction, type CodBook } from '@/lib/money-rules';
import { useLoad } from '@/lib/use-load';

export default function CashRecord() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad<CodBook>('/api/app/admin/money/cod');
  const r = load.data?.rows.find((x) => x.id === id);
  const { act, busy, notice } = useAct(load.reload);
  const mayAct = useSuperAdmin();
  const [typed, setTyped] = useState<string | null>(null);
  const [notes, setNotes] = useState<string | null>(null);
  if (!r) return <Screen title="Cash" back load={load}>{load.data && <Empty title="This record is not in the list any more" />}</Screen>;

  const text = typed ?? String(r.collected ?? r.due);
  const amount = readRupees(text);
  const who = r.rider ?? r.phone ?? 'the rider';
  const sum = amount === null ? '' : rupees(amount);
  const ASK: Record<CodAction, { title: string; body: string; yes: string; danger?: boolean; done: string }> = {
    reconcile: { title: `Reconcile ${sum}?`, body: `Order ${r.code}, rider ${who}. Only when this cash is in Flavrly's bank. It is final: the record can no longer be changed.`, yes: 'Reconcile', done: 'Reconciled.' },
    'mark-collected': { title: `Mark ${sum} as collected?`, body: `Order ${r.code}. ${who} collected ${sum} of ${rupees(r.due)} from the customer and still owes it to Flavrly.`, yes: 'Mark as collected', done: 'Marked as collected.' },
    'mark-mismatch': { title: `Mark a mismatch of ${sum}?`, body: `Order ${r.code}. Flavrly received ${sum} from ${who}, and ${rupees(r.due)} was due. The rest stays counted as cash the rider owes.`, yes: 'Mark mismatch', danger: true, done: 'Marked as a mismatch.' },
    waive: { title: `Waive ${rupees(r.due)}?`, body: `Order ${r.code}. ${who} no longer owes this cash, and Flavrly gives it up. It is final: the record can no longer be changed.`, yes: 'Waive', danger: true, done: 'Waived.' },
  };
  const LABEL: Record<CodAction, string> = { reconcile: 'Reconcile', 'mark-collected': 'Mark cash collected', 'mark-mismatch': 'Mark mismatch', waive: 'Waive' };
  const go = (a: CodAction) => {
    const { done, ...ask } = ASK[a];
    return act({ id: a, path: `/api/platform/cod/${r.id}/${a}`, ask, done, json: codBody(a, amount, notes ?? r.notes ?? '') });
  };

  return (
    <Screen title={r.code} back load={load}>
      {notice}
      <Card>
        <Badge text={COD[r.status]?.[0] ?? r.status} tone={COD[r.status]?.[1]} />
        <Line label="Amount due" value={rupees(r.due)} strong />
        <Line label="Collected" value={r.collected === null ? '—' : rupees(r.collected)} />
        <Line label="Order total" value={rupees(r.total)} />
        <Line label="Rider" value={r.rider ?? '—'} raw />
        <Line label="Phone" value={r.phone ?? '—'} raw />
        <Line label="Created" value={dayClock(r.createdAt)} />
        {r.collectedAt && <Line label="Collected at" value={dayClock(r.collectedAt)} />}
        {r.reconciledAt && <Line label="Reconciled at" value={dayClock(r.reconciledAt)} />}
      </Card>
      {codSettled(r.status) ? (
        <Card><Txt>This cash is settled and can no longer be changed.</Txt>{r.notes ? <Txt translate="no">{r.notes}</Txt> : null}</Card>
      ) : mayAct ? (
        <>
          <Field label="Amount in rupees" value={text} onChangeText={setTyped} keyboardType="decimal-pad" error={amount === null ? 'Enter an amount like 250 or 250.50.' : null} hint="For a mismatch, enter what Flavrly received. The rest stays counted as cash the rider owes until you reconcile or waive it." />
          <Field label="Notes (saved in the log)" value={notes ?? r.notes ?? ''} onChangeText={setNotes} multiline />
          {codActions(r.status).map((a) => (
            <Button key={a} title={LABEL[a]} kind={a === 'reconcile' ? 'primary' : a === 'mark-collected' ? 'success' : 'outline'} busy={busy === a} disabled={!!busy || (a !== 'waive' && amount === null)} onPress={() => void go(a)} />
          ))}
        </>
      ) : null}
    </Screen>
  );
}
