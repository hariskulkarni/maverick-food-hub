/** Exceptions of Flavrly PG, and the steps that need two super admins. The same routes and rules as /platform/youpi/ops. */
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Heading, Line, Pick, useAct } from '@/components/platform-money';
import { readDay } from '@/components/platform/rules';
import { Badge, Button, Card, Chips, Empty, Field, Screen, StatTile, Txt, useFeedback } from '@/components/ui';
import { dayClock } from '@/lib/format';
import {
  minutesToTime, OPS_ACTION, OPS_APPROVE, paise, paiseToRupees, pgCanAcceptLate, pgCanAllocate, pgCanVoid, pgHealth, pgRefundKey, pgRefundKind, proposalOpen, rupeesToPaise, timeToMinutes,
  type PgException, type PgOps,
} from '@/lib/money-rules';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

type Act = ReturnType<typeof useAct>;
interface Props { act: Act['act']; busy: Act['busy']; ops: PgOps; me: string }
const TABS = [{ id: 'exceptions', label: 'Exceptions' }, { id: 'approve', label: 'Approvals' }, { id: 'bank', label: 'Bank entry' }, { id: 'allocate', label: 'Allocation' }, { id: 'dead', label: 'Stuck messages' }, { id: 'health', label: 'Health' }] as const;
type Tab = (typeof TABS)[number]['id'];
const REASON = { label: 'Reason', min: 1, max: 1000 };
const URL = '/api/platform/youpi';
const Wrap = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{children}</View>;

export default function PgOperations() {
  const load = useLoad<{ currentUserId: string; ops: PgOps }>('/api/app/admin/money/youpi/ops', { everyMs: 30_000, on: 'money' });
  const { act, busy, notice } = useAct(load.reload);
  const [tab, setTab] = useState<Tab>('exceptions');
  // Kept here: a look at another tab must not lose what was typed.
  const [prop, setProp] = useState({ attemptId: '', bankTransactionId: '', reason: '' });
  const [entry, setEntry] = useState(NO_ENTRY);
  const d = load.data;
  const count: Partial<Record<Tab, number>> = d ? {
    exceptions: d.ops.exceptions.length, approve: d.ops.opsProposals.length, bank: d.ops.pendingEntries.length, allocate: d.ops.proposals.filter(proposalOpen).length, dead: d.ops.deadInbox.length + d.ops.deadOutbox.length,
  } : {};
  const p = d && { act, busy, ops: d.ops, me: d.currentUserId };
  return (
    <Screen title="Flavrly PG operations" back load={load} top={<Chips<Tab> value={tab} onChange={setTab} items={TABS.map((t) => ({ ...t, count: count[t.id] }))} />}>
      {notice}
      {p && tab === 'exceptions' && (
        <>
          {p.ops.exceptions.length === 0 && <Empty title="No open exceptions" />}
          {p.ops.exceptions.map((e) => <Exception key={e.id} {...p} e={e} allocate={() => { setProp({ attemptId: e.attemptId!, bankTransactionId: e.bankTransactionId!, reason: `Resolves ${e.kind} exception ${e.id}` }); setTab('allocate'); }} />)}
        </>
      )}
      {p && tab === 'approve' && <Approvals {...p} />}
      {p && tab === 'bank' && <BankEntry {...p} f={entry} setF={setEntry} />}
      {p && tab === 'allocate' && <Allocation {...p} prop={prop} setProp={setProp} />}
      {p && tab === 'dead' && <Dead {...p} />}
      {p && tab === 'health' && <Wrap>{pgHealth(p.ops).map((h) => <StatTile key={h.label} label={h.label} value={h.value} icon={h.warn ? 'alert-circle' : 'checkmark-circle'} tone={h.warn ? 'warning' : 'success'} />)}</Wrap>}
    </Screen>
  );
}

function Exception({ e, act, busy, allocate }: Props & { e: PgException; allocate: () => void }) {
  const [form, setForm] = useState<'refund' | 'resolve' | null>(null);
  const [amount, setAmount] = useState(paiseToRupees(e.amountPaise));
  const [reason, setReason] = useState(`Refund for ${e.kind} exception ${e.id}`);
  const [dest, setDest] = useState('');
  const [note, setNote] = useState('');
  const kind = pgRefundKind(e);
  const sum = rupeesToPaise(amount);
  const where = e.restaurantName ?? 'this restaurant';

  const refund = async () => {
    if (!kind || !sum) return;
    const r = await act({
      id: `refund${e.id}`, path: `${URL}/refunds`, done: 'Refund asked for. It now needs a second person.',
      json: { attemptId: e.attemptId, kind, amountPaise: sum, reason: reason.trim(), destinationRef: dest.trim() || undefined, idempotencyKey: pgRefundKey(e.id, kind, sum) },
      ask: { title: `Ask for a refund of ${paise(sum)}?`, body: `To the customer of ${where}. Nothing is sent now. Another person approves it on the Flavrly PG page of the restaurant, the restaurant sends the money from its own bank, and the bank reference completes it.`, yes: `Ask for ${paise(sum)}` },
    });
    if (r) setForm(null);
  };
  const resolve = async (status: 'RESOLVED' | 'ACKNOWLEDGED') => {
    const r = await act({
      id: `${status}${e.id}`, path: `${URL}/exceptions/${e.id}/resolve`, json: { resolution: note.trim(), status }, done: 'Exception updated.',
      ask: { title: status === 'RESOLVED' ? 'Resolve this exception?' : 'Acknowledge this exception?', body: `${e.kind}, ${where}, ${paise(e.amountPaise)}. ${status === 'RESOLVED' ? 'It leaves the list.' : 'It stays in the list.'}`, yes: status === 'RESOLVED' ? 'Resolve' : 'Acknowledge' },
    });
    if (r) { setForm(null); setNote(''); }
  };
  const acceptLate = () => act({
    id: `late${e.id}`, path: `${URL}/ops-actions`, json: (why: string) => ({ action: 'LATE_ACCEPT', bankTransactionId: e.bankTransactionId, reason: why }), done: 'Proposed. A second super admin must approve.',
    ask: { title: `Accept the late payment of ${paise(e.amountPaise)}?`, body: `The money of the customer of ${where} came after the payment window closed. A second super admin approves, then the restaurant must confirm that it can still make the order. Only then is the payment taken.`, yes: 'Propose', reason: REASON },
  });
  const close = () => act({
    id: `void${e.id}`, path: `${URL}/ops-actions`, json: (why: string) => ({ action: 'ATTEMPT_VOID', attemptId: e.attemptId, reason: why }), done: 'Proposed. A second super admin must approve.',
    ask: { title: 'Void this payment attempt?', body: `Attempt ${e.attemptId}, ${where}, ${paise(e.amountPaise)}. The customer can then pay again. It works only when there is no sign of a payment, and the server checks that again at the approval.`, yes: 'Propose void', danger: true, reason: REASON },
  });

  return (
    <Card>
      <Line label={e.restaurantName ?? 'Unknown restaurant'} value={paise(e.amountPaise)} strong raw />
      <Wrap><Badge text={e.kind.replace(/_/g, ' ')} tone="warning" /><Badge text={e.status.replace(/_/g, ' ')} /></Wrap>
      <Txt v="small" color="muted">{dayClock(e.createdAt)}</Txt>
      {e.attemptId && <Line label="Attempt" value={e.attemptId} raw />}
      {e.bankTransactionId && <Line label="Bank transaction" value={e.bankTransactionId} raw />}
      {e.orderId && <Line label="Order" value={e.orderId} raw />}
      {e.detail != null && <Txt v="small" color="muted" translate="no" selectable>{JSON.stringify(e.detail)}</Txt>}
      {form === 'refund' && (
        <>
          <Field label="Amount in rupees" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" error={sum === null ? 'Enter an amount like 250.00.' : null} />
          <Field label="Reason" value={reason} onChangeText={setReason} multiline maxLength={1000} />
          <Field label="UPI ID or account of the customer, masked (optional)" value={dest} onChangeText={setDest} autoCapitalize="none" autoCorrect={false} maxLength={120} placeholder="r***@bank" />
          <Button title={sum ? `Ask for a refund of ${paise(sum)}` : 'Enter an amount'} busy={busy === `refund${e.id}`} disabled={!!busy || !sum || !reason.trim()} onPress={() => void refund()} />
        </>
      )}
      {form === 'resolve' && (
        <>
          <Field label="What was done" value={note} onChangeText={setNote} multiline />
          <Button title="Resolve" busy={busy === `RESOLVED${e.id}`} disabled={!!busy || !note.trim()} onPress={() => void resolve('RESOLVED')} />
          <Button kind="soft" title="Acknowledge only" busy={busy === `ACKNOWLEDGED${e.id}`} disabled={!!busy || !note.trim()} onPress={() => void resolve('ACKNOWLEDGED')} />
        </>
      )}
      {form ? <Button kind="outline" title="Cancel" disabled={!!busy} onPress={() => setForm(null)} /> : (
        <Wrap>
          {kind && <Button small kind="outline" title="Refund" disabled={!!busy} onPress={() => setForm('refund')} />}
          {pgCanAcceptLate(e) && <Button small kind="outline" title="Accept late payment" busy={busy === `late${e.id}`} disabled={!!busy} onPress={() => void acceptLate()} />}
          {pgCanVoid(e) && <Button small kind="outline" title="Void attempt" busy={busy === `void${e.id}`} disabled={!!busy} onPress={() => void close()} />}
          {pgCanAllocate(e) && <Button small kind="outline" title="Propose allocation" disabled={!!busy} onPress={allocate} />}
          <Button small kind="soft" title="Resolve" disabled={!!busy} onPress={() => setForm('resolve')} />
        </Wrap>
      )}
    </Card>
  );
}

function Approvals({ act, busy, ops, me }: Props) {
  const [txn, setTxn] = useState('');
  const reverse = async () => {
    const r = await act({
      id: 'reverse', path: `${URL}/ops-actions`, json: (reason: string) => ({ action: 'REVERSAL', bankTransactionId: txn.trim(), reason }), done: 'Proposed. A second super admin must approve.',
      ask: { title: 'Propose a bank reversal?', body: `Bank transaction ${txn.trim()}. Use it when the bank took a credit back. A second super admin approves. The credit is then marked as reversed; the order and the payment are not changed.`, yes: 'Propose reversal', danger: true, reason: { ...REASON, label: 'Evidence of the bank (reference, date)' } },
    });
    if (r) setTxn('');
  };
  return (
    <>
      <Txt color="muted">Each of these needs a second super admin. Nobody approves their own proposal.</Txt>
      {ops.opsProposals.length === 0 && <Empty title="Nothing waiting" />}
      {ops.opsProposals.map((p) => {
        const mine = p.proposedById === me;
        const what = OPS_ACTION[p.action] ?? p.action;
        const facts = `${p.restaurantName ?? '—'}, ${paise(p.amountPaise)}.`;
        return (
          <Card key={p.id}>
            <Line label={what} value={paise(p.amountPaise)} strong />
            <Txt translate="no">{p.restaurantName ?? '—'}</Txt>
            {p.attemptId && <Line label="Attempt" value={p.attemptId} raw />}
            {p.bankTransactionId && <Line label="Bank transaction" value={p.bankTransactionId} raw />}
            <Txt translate="no">{p.reason}</Txt>
            <Txt v="small" color="muted">{dayClock(p.createdAt)}</Txt>
            {mine && <Txt v="small" color="muted">You proposed this, so another super admin must approve it.</Txt>}
            <Wrap>
              {!mine && <Button small kind="success" title="Approve" busy={busy === `ok${p.id}`} disabled={!!busy} onPress={() => void act({
                id: `ok${p.id}`, path: `${URL}/ops-actions/${p.id}`, json: { decision: 'APPROVE' }, done: 'Approved.',
                ask: { title: `Approve: ${what}?`, body: `${facts} ${OPS_APPROVE[p.action] ?? ''} Your approval is recorded with your name.`, yes: 'Approve', danger: p.action !== 'LATE_ACCEPT' },
              })} />}
              <Button small kind="outline" title={mine ? 'Withdraw' : 'Reject'} busy={busy === `no${p.id}`} disabled={!!busy} onPress={() => void act({
                id: `no${p.id}`, path: `${URL}/ops-actions/${p.id}`, json: (note: string) => ({ decision: 'REJECT', note }), done: mine ? 'Withdrawn.' : 'Rejected.',
                ask: { title: mine ? `Withdraw: ${what}?` : `Reject: ${what}?`, body: `${facts} Nothing is changed. The proposal is closed.`, yes: mine ? 'Withdraw' : 'Reject', reason: REASON },
              })} />
            </Wrap>
          </Card>
        );
      })}
      <Card>
        <Heading>Bank took a credit back</Heading>
        <Field label="Bank transaction ID" value={txn} onChangeText={setTxn} autoCapitalize="none" autoCorrect={false} maxLength={64} />
        <Button kind="outline" title="Propose reversal" busy={busy === 'reverse'} disabled={!!busy || !txn.trim()} onPress={() => void reverse()} />
      </Card>
    </>
  );
}

const NO_ENTRY = { receivingAccountId: '', direction: 'CREDIT', amount: '', bankReference: '', day: '', time: '', narration: '' };
function BankEntry({ act, busy, ops, me, f, setF }: Props & { f: typeof NO_ENTRY; setF: (f: typeof NO_ENTRY) => void }) {
  const { toast } = useFeedback();
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const account = ops.accounts.find((a) => a.id === f.receivingAccountId);
  const sum = rupeesToPaise(f.amount), day = readDay(f.day), min = timeToMinutes(f.time);
  const time = min !== null && min < 1440 ? minutesToTime(min) : null;
  const ready = account && sum && day && time && f.bankReference.trim().length >= 4;
  const save = async () => {
    if (!account || !sum || !day || !time) return;
    const r = await act<{ duplicate?: boolean }>({
      id: 'entry', path: `${URL}/bank-entries`,
      json: { receivingAccountId: account.id, direction: f.direction, amount: paiseToRupees(sum), bankReference: f.bankReference.trim(), valueAt: `${day}T${time}`, narration: f.narration.trim() },
      ask: { title: f.direction === 'CREDIT' ? `Enter a credit of ${paise(sum)}?` : `Enter a debit of ${paise(sum)}?`, body: `${account.restaurantName}, ${account.vpa}. Reference ${f.bankReference.trim()}, ${f.day} ${time}. It counts only after another super admin approves it.`, yes: 'Save entry' },
    });
    if (!r) return;
    // The server answers OK for a reference it already has, and saves nothing.
    if (r.duplicate) return toast('This bank reference was entered before. Nothing new was saved.', 'danger');
    toast('Saved. It waits for a second super admin.');
    setF({ ...NO_ENTRY, receivingAccountId: f.receivingAccountId, direction: f.direction });
  };
  return (
    <>
      <Card>
        <Heading>Enter a line of the bank statement</Heading>
        <Txt color="muted">Write it exactly as the bank shows it. It waits until another super admin approves it.</Txt>
        <Pick label="Receiving account" icon="card" value={f.receivingAccountId} onChange={set('receivingAccountId')} items={ops.accounts.map((a) => ({ id: a.id, name: a.restaurantName, sub: a.vpa }))} />
        <Chips<string> value={f.direction} onChange={set('direction')} items={[{ id: 'CREDIT', label: 'Money in' }, { id: 'DEBIT', label: 'Money out' }]} />
        <Field label="Amount in rupees" value={f.amount} onChangeText={set('amount')} keyboardType="decimal-pad" placeholder="250.00" error={f.amount && !sum ? 'Enter an amount like 250.00.' : null} />
        <Field label="Bank reference (UTR or RRN)" value={f.bankReference} onChangeText={set('bankReference')} autoCapitalize="characters" autoCorrect={false} maxLength={64} />
        <Field label="Day" value={f.day} onChangeText={set('day')} keyboardType="numbers-and-punctuation" placeholder="31/12/2026" error={f.day && !day ? 'Write the day like 31/12/2026.' : null} />
        <Field label="Time (India)" value={f.time} onChangeText={set('time')} keyboardType="numbers-and-punctuation" placeholder="18:30" error={f.time && !time ? 'Write the time like 18:30.' : null} />
        <Field label="Text of the bank (optional)" value={f.narration} onChangeText={set('narration')} maxLength={500} hint="Account numbers and UPI IDs are masked." />
        <Button title="Save entry" busy={busy === 'entry'} disabled={!!busy || !ready} onPress={() => void save()} />
      </Card>
      <Heading>Waiting for approval</Heading>
      {ops.pendingEntries.length === 0 && <Empty title="Nothing waiting" />}
      {ops.pendingEntries.map((t) => {
        const mine = t.enteredById === me;
        return (
          <Card key={t.id}>
            <Line label={t.direction === 'CREDIT' ? 'Money in' : 'Money out'} value={paise(t.amountPaise)} strong />
            <Txt translate="no">{t.restaurantName ?? '—'}</Txt>
            <Line label="Reference" value={t.bankReference} raw />
            <Line label="On the statement" value={dayClock(t.valueAt)} />
            <Line label="Entered" value={dayClock(t.createdAt)} />
            {t.narrationRedacted ? <Txt v="small" translate="no">{t.narrationRedacted}</Txt> : null}
            {mine ? <Txt v="small" color="muted">You entered this, so another super admin must approve it.</Txt> : (
              <Button small kind="success" title="Approve" busy={busy === t.id} disabled={!!busy} onPress={() => void act({
                id: t.id, path: `${URL}/bank-entries/${t.id}/approve`, done: 'Entry approved.',
                ask: { title: `Approve ${paise(t.amountPaise)}?`, body: `${t.restaurantName ?? '—'}, ${t.direction === 'CREDIT' ? 'money in' : 'money out'}, reference ${t.bankReference}. Check it against the bank statement first. It can then be matched with an order.`, yes: 'Approve' },
              })} />
            )}
          </Card>
        );
      })}
    </>
  );
}

function Allocation({ act, busy, ops, me, prop, setProp }: Props & { prop: { attemptId: string; bankTransactionId: string; reason: string }; setProp: (p: { attemptId: string; bankTransactionId: string; reason: string }) => void }) {
  const { toast } = useFeedback();
  const propose = async () => {
    const r = await act({
      id: 'prop', path: `${URL}/allocations`, json: { attemptId: prop.attemptId.trim(), bankTransactionId: prop.bankTransactionId.trim(), reason: prop.reason.trim() }, done: 'Proposed. A second super admin must approve.',
      ask: { title: 'Propose this allocation?', body: `Bank transaction ${prop.bankTransactionId.trim()} is counted as the payment of attempt ${prop.attemptId.trim()}, after another super admin approves. Account and amount must match exactly.`, yes: 'Propose' },
    });
    if (r) setProp({ attemptId: '', bankTransactionId: '', reason: '' });
  };
  const approve = async (p: PgOps['proposals'][number], facts: string) => {
    const r = await act<{ ok?: boolean }>({
      id: `ok${p.id}`, path: `${URL}/allocations/${p.id}/approve`,
      ask: { title: `Approve the allocation of ${paise(p.amountPaise)}?`, body: `${facts} The bank credit then counts as the payment of this order.`, yes: 'Approve' },
    });
    // The server also answers OK when it did not take the credit as the payment (late, already paid, other amount).
    if (r) toast(r.ok ? 'Allocation approved.' : 'The credit was not counted as the payment of this order. Look at the exceptions.', r.ok ? undefined : 'danger');
  };
  return (
    <>
      <Card>
        <Heading>Match a bank credit with a payment</Heading>
        <Txt color="muted">Only when the UTR is missing or not clear and you have other evidence. The server still wants the same account and the exact amount.</Txt>
        <Field label="Payment attempt ID" value={prop.attemptId} onChangeText={(attemptId) => setProp({ ...prop, attemptId })} autoCapitalize="none" autoCorrect={false} maxLength={64} />
        <Field label="Bank transaction ID" value={prop.bankTransactionId} onChangeText={(bankTransactionId) => setProp({ ...prop, bankTransactionId })} autoCapitalize="none" autoCorrect={false} maxLength={64} />
        <Field label="Evidence" value={prop.reason} onChangeText={(reason) => setProp({ ...prop, reason })} multiline maxLength={1000} />
        <Button title="Propose" busy={busy === 'prop'} disabled={!!busy || Object.values(prop).some((v) => !v.trim())} onPress={() => void propose()} />
      </Card>
      <Heading>Proposals of the last 30 days</Heading>
      {ops.proposals.length === 0 && <Empty title="No proposals" />}
      {ops.proposals.map((p) => {
        const mine = p.proposedById === me, open = proposalOpen(p);
        const facts = `${p.restaurantName ?? '—'}, ${paise(p.amountPaise)}, attempt ${p.attemptId ?? '—'}, bank transaction ${p.bankTransactionId ?? '—'}.`;
        return (
          <Card key={p.id}>
            <Txt v="strong" num>{paise(p.amountPaise)}</Txt>
            <Badge text={p.decision === 'APPROVED' ? 'Approved' : p.decision === 'REJECTED' ? 'Rejected' : open ? 'Waiting' : 'Closed'} tone={p.decision === 'APPROVED' ? 'success' : open ? 'warning' : 'neutral'} />
            <Line label="Attempt" value={p.attemptId ?? '—'} raw />
            <Line label="Bank transaction" value={p.bankTransactionId ?? '—'} raw />
            <Txt translate="no">{p.reason}</Txt>
            <Txt v="small" color="muted">{dayClock(p.createdAt)}</Txt>
            {open && mine && <Txt v="small" color="muted">You proposed this, so another super admin must approve it.</Txt>}
            {open && (
              <Wrap>
                {!mine && <Button small kind="success" title="Approve" busy={busy === `ok${p.id}`} disabled={!!busy} onPress={() => void approve(p, facts)} />}
                <Button small kind="outline" title={mine ? 'Withdraw' : 'Reject'} busy={busy === `no${p.id}`} disabled={!!busy} onPress={() => void act({
                  id: `no${p.id}`, path: `${URL}/allocations/${p.id}/reject`, json: (reason: string) => ({ reason }), done: mine ? 'Withdrawn.' : 'Rejected.',
                  ask: { title: mine ? 'Withdraw this allocation?' : 'Reject this allocation?', body: `${facts} Nothing is allocated. The proposal is closed and cannot be approved later.`, yes: mine ? 'Withdraw' : 'Reject', reason: REASON },
                })} />
              </Wrap>
            )}
          </Card>
        );
      })}
    </>
  );
}

function Dead({ act, busy, ops }: Props) {
  const items = [
    ...ops.deadOutbox.map((o) => ({ id: o.id, type: 'outbox', title: o.topic, ref: o.aggregateId, attempts: o.attempts, error: o.lastError, at: o.createdAt, gone: false })),
    ...ops.deadInbox.map((w) => ({ id: w.id, type: 'webhook', title: w.eventType, ref: w.providerEventId ?? w.id, attempts: w.attempts, error: w.error, at: w.createdAt, gone: w.redacted })),
  ];
  return (
    <>
      <Txt color="muted">Send a message again only after the cause in the error is fixed. This moves no money.</Txt>
      {items.length === 0 && <Empty title="No stuck messages" />}
      {items.map((x) => (
        <Card key={`${x.type}${x.id}`}>
          <Txt v="strong" translate="no">{x.title}</Txt>
          <Badge text={x.type === 'outbox' ? 'From Flavrly' : 'From the gateway'} />
          <Line label="Reference" value={x.ref} raw />
          <Line label="Tries" value={String(x.attempts)} />
          {x.error ? <Txt v="small" translate="no" selectable>{x.error}</Txt> : null}
          <Txt v="small" color="muted">{dayClock(x.at)}</Txt>
          {x.gone ? <Txt v="small" color="muted">Its text was deleted after the storage time, so it cannot be sent again.</Txt> : (
            <Button small kind="outline" icon="refresh" title="Send again" busy={busy === x.id} disabled={!!busy} onPress={() => void act({
              id: x.id, path: `${URL}/dead-letters`, json: { type: x.type, id: x.id }, done: 'It is tried again in a moment.',
              ask: { title: 'Send this message again?', body: `${x.title}, ${x.ref}. It starts again from the first try. Your name is recorded.`, yes: 'Send again' },
            })} />
          )}
        </Card>
      ))}
    </>
  );
}
