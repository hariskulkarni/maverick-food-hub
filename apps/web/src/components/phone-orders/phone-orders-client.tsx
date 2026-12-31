'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, PhoneCall, Plus, WifiOff } from 'lucide-react';
import { toast } from 'sonner';
import { SoundToggle } from '@/components/sound-toggle';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useNotificationSound } from '@/hooks/use-notification-sound';
import type { PhoneOrderDetail, PhoneOrderRow } from '@/lib/phone-order';
import { cn, fmtDate } from '@/lib/utils';
import { callFor } from './api';
import { useNow } from './countdown';
import { clearDraft, draftFromDetail, emptyDraft, isWaiting, loadDraft, saveDraft, shouldCall, type Draft } from './draft';
import { LiveList } from './live-list';
import { NewOrder } from './new-order';
import { Note } from './parts';
import { SendPanel } from './send-panel';
import { StaffProvider } from './staff';
import { usePhoneOrders } from './use-phone-orders';

type View = 'new' | 'waiting' | 'today';

export function PhoneOrdersClient({ restaurantId, branches, channel, assistant }: {
  restaurantId: string;
  /** A new order starts at the first one. */
  branches: { id: string; name: string }[];
  /** Live events; null for admin assistants, whose list is only polled. */
  channel: string | null;
  /** Admin assistants work for many restaurants: name this one everywhere. */
  assistant?: { restaurantName: string; onChange: () => void };
}) {
  const call = useMemo(() => callFor(restaurantId), [restaurantId]);
  const [view, setView] = useState<View>('new');
  const [draft, setDraft] = useState<Draft | null>(null); // null until this tab's kept draft has been read
  const [missing, setMissing] = useState<string[]>([]);
  /** The order just saved, and the one whose link is being sent again. */
  const [saved, setSaved] = useState<PhoneOrderRow | null>(null);
  const [sending, setSending] = useState<PhoneOrderRow | null>(null);
  const chime = useNotificationSound('/sounds/admin.mp3');

  const onPaid = useCallback((rows: PhoneOrderRow[]) => {
    chime.play();
    for (const r of rows) toast.success(`${r.code} is paid. The kitchen has it.`, { description: r.callerName, duration: 10_000 });
  }, [chime.play]); // eslint-disable-line react-hooks/exhaustive-deps
  const { rows, skew, syncedAt, error, refresh } = usePhoneOrders(call, channel, onPaid);

  useEffect(() => {
    setDraft(loadDraft(restaurantId, branches.map((b) => b.id)) ?? emptyDraft(branches[0].id));
  }, [restaurantId, branches]);
  useEffect(() => { if (draft) saveDraft(restaurantId, draft); }, [restaurantId, draft]);
  const change = useCallback((f: (d: Draft) => Draft) => setDraft((d) => d && f(d)), []);

  const waiting = (rows ?? []).filter(isWaiting);
  const now = useNow(skew, waiting.length > 0);
  const calls = waiting.filter((r) => shouldCall(r, now));

  // One sound for each order whose time is nearly up.
  const rung = useRef(new Set<string>());
  const due = calls.map((r) => `${r.id}:${r.expiresAt}`).join();
  useEffect(() => {
    const fresh = due.split(',').filter((k) => k && !rung.current.has(k));
    fresh.forEach((k) => rung.current.add(k));
    if (fresh.length) chime.play();
  }, [due, chime.play]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The list is the truth; the row from an answer only fills the gap until it arrives. */
  const latest = (r: PhoneOrderRow | null) => (r && rows?.find((x) => x.id === r.id)) ?? r;
  function onRow(r: PhoneOrderRow) {
    setSaved((s) => (s?.id === r.id ? r : s));
    setSending((s) => (s?.id === r.id ? r : s));
    void refresh();
  }

  const started = !!draft && (draft.lines.length > 0 || !!draft.phone);
  function startNew() {
    setSaved(null);
    setMissing([]);
    setDraft(emptyDraft(draft?.branchId ?? branches[0].id));
    setView('new');
  }

  const branchName = branches.length > 1 && branches.find((b) => b.id === (saved ?? draft)?.branchId)?.name;
  const place = assistant ? [assistant.restaurantName, view === 'new' && branchName].filter(Boolean).join(', ') : null;
  const staff = useMemo(() => ({ call, place }), [call, place]);

  function changeRestaurant() {
    if (started && !confirm(`You have an order for ${assistant!.restaurantName} that is not saved. Drop it and change the restaurant?`)) return;
    clearDraft();
    assistant!.onChange();
  }

  async function edit(r: PhoneOrderRow) {
    if (started && draft?.edit?.id !== r.id && !confirm('You have an order you have not saved yet. Drop it and change this one?')) return;
    const got = await call<PhoneOrderDetail>(`/api/admin/phone-orders/${r.id}`);
    if (!got.ok) return void toast.error(got.error);
    const next = draftFromDetail(got.data);
    setDraft(next.draft);
    setMissing(next.missing);
    setSaved(null);
    setSending(null);
    setView('new');
  }

  function changeBranch(branchId: string) {
    if (draft?.lines.length && !confirm('Each branch has its own menu. Change the branch and clear the dishes?')) return;
    change((d) => ({ ...d, branchId, lines: [] }));
  }

  const tab = (id: View, label: string, count?: number) => (
    <button
      type="button"
      aria-pressed={view === id}
      onClick={() => setView(id)}
      className={cn('min-h-11 rounded-full border px-4 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', view === id ? 'border-primary bg-primary/10 font-semibold text-primary' : 'bg-card hover:bg-accent')}
    >
      {label}{!!count && <span className="ml-1.5 tabular-nums">({count})</span>}
    </button>
  );
  const list = { skew, onRow, onSend: setSending, onEdit: edit };
  const savedNow = latest(saved);
  const sendingNow = latest(sending);

  return (
    <StaffProvider value={staff}>
    <div className={cn('space-y-4', place && 'pb-16')}>
      {assistant && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-primary/40 bg-primary/5 px-4 py-3">
          <p className="min-w-0 break-words">Taking orders for <b className="text-lg">{place}</b></p>
          <Button type="button" variant="outline" className="h-11" onClick={changeRestaurant}>Change restaurant</Button>
        </div>
      )}
      {error && (
        <Note tone="bad" role="alert" className="flex items-start gap-3">
          <WifiOff className="mt-0.5 size-5 shrink-0" aria-hidden />
          <span>
            <b>Not up to date.</b> {error} {syncedAt ? `The list is from ${fmtDate(new Date(syncedAt), { hour: 'numeric', minute: '2-digit' })}.` : ''} Trying again by itself.
          </span>
        </Note>
      )}
      <div role="alert">
        {calls.map((r) => (
          <div key={r.id} className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning bg-warning/15 px-4 py-2 text-sm">
            <span><b>Call the customer.</b> {r.callerName} has not paid for {r.code} and the link ends soon.</span>
            <Button asChild className="h-11"><a href={`tel:${r.phone}`}><PhoneCall aria-hidden /> Call {r.callerName}</a></Button>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {tab('new', draft?.edit ? `Changing ${draft.edit.code}` : 'New order')}
        {tab('waiting', 'Waiting for payment', waiting.length)}
        {tab('today', 'Today')}
        <SoundToggle enabled={chime.enabled} onToggle={chime.setEnabled} className="min-h-11 sm:ml-auto" />
      </div>

      {view === 'new' && (savedNow ? (
        <section aria-label="Send the payment link" className="mx-auto max-w-lg space-y-4">
          <SavedHead row={savedNow} />
          {isWaiting(savedNow) && savedNow.stage !== 'PAYING' && <SendPanel key={savedNow.id} row={savedNow} skew={skew} onRow={onRow} />}
          <Button type="button" variant="outline" className="h-12 w-full" onClick={startNew}><Plus aria-hidden /> Take another order</Button>
        </section>
      ) : draft && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            {branches.length > 1 && (
              <label className="flex items-center gap-2 text-sm font-medium">
                Branch
                <select value={draft.branchId} disabled={!!draft.edit} onChange={(e) => changeBranch(e.target.value)} className="h-11 max-w-56 rounded-md border border-input bg-background px-3 text-base">
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </label>
            )}
            {started && (
              <Button type="button" variant="ghost" className="ml-auto h-11 text-muted-foreground" onClick={() => { if (confirm(draft.edit ? `Stop changing ${draft.edit.code}? It stays as it was.` : 'Clear this order and start again?')) startNew(); }}>
                {draft.edit ? 'Stop changing' : 'Start again'}
              </Button>
            )}
          </div>
          <NewOrder
            key={draft.requestId} draft={draft} setDraft={change} missing={missing} setMissing={setMissing}
            onOpen={(r) => { setSending(r); void refresh(); }}
            onSaved={(r) => { setSaved(r); setMissing([]); setDraft(emptyDraft(r.branchId)); window.scrollTo({ top: 0 }); void refresh(); }}
          />
        </>
      ))}

      {view !== 'new' && (rows === null ? (
        <div role="status" className="grid gap-3 xl:grid-cols-2">
          <span className="sr-only">Loading phone orders</span>
          {[0, 1].map((i) => <div key={i} className="h-40 animate-pulse rounded-2xl bg-muted motion-reduce:animate-none" />)}
        </div>
      ) : view === 'waiting' ? (
        <LiveList {...list} rows={waiting} empty={{ title: 'Nobody has to pay', description: 'Phone orders wait here until the customer has paid.' }} />
      ) : (
        <LiveList {...list} rows={rows} empty={{ title: 'No phone orders today', description: 'When a customer calls, start with their number under New order.' }} />
      ))}

      <Dialog open={!!sendingNow} onOpenChange={(o) => { if (!o) setSending(null); }}>
        <DialogContent>
          {sendingNow && (
            <>
              <DialogHeader>
                <DialogTitle>{sendingNow.callerName}, {sendingNow.code}</DialogTitle>
                <DialogDescription>{assistant && `${assistant.restaurantName}. `}{sendingNow.itemsSummary}</DialogDescription>
              </DialogHeader>
              {isWaiting(sendingNow) && sendingNow.stage !== 'PAYING' ? <SendPanel key={sendingNow.id} row={sendingNow} skew={skew} onRow={onRow} /> : <SavedHead row={sendingNow} />}
              {sendingNow.canEdit && <Button type="button" variant="outline" className="h-11" onClick={() => void edit(sendingNow)}>Edit the order</Button>}
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Stays on the screen while the page scrolls. On phones the order form names the restaurant in its own bar. */}
      {place && (
        <p className={cn('safe-bottom fixed inset-x-0 bottom-0 z-30 break-words border-t bg-background px-4 py-2 text-center text-sm md:left-[240px]', view === 'new' && !savedNow && 'hidden lg:block')}>
          Taking orders for <b>{place}</b>
        </p>
      )}
    </div>
    </StaffProvider>
  );
}

function SavedHead({ row }: { row: PhoneOrderRow }) {
  const text = row.stage === 'PAID' ? { title: `${row.code} is paid`, body: 'The kitchen has the order. You can end the call.' }
    : row.stage === 'PAYING' ? { title: 'The customer is paying', body: 'The kitchen gets the order as soon as the payment is confirmed.' }
    : isWaiting(row) && row.text === 'SENT' ? { title: `${row.code} is saved`, body: 'The customer has the payment link. The kitchen gets the order after they pay.' }
    : isWaiting(row) ? { title: `${row.code} is saved`, body: 'Now send the payment link. The kitchen gets the order after the customer pays.' }
    : { title: `${row.code} is closed`, body: row.problem ?? 'The payment link no longer works.' };
  return (
    <div role="status" className="flex items-start gap-3 rounded-2xl border bg-card p-4">
      <CheckCircle2 className={cn('mt-0.5 size-6 shrink-0', row.stage === 'PAID' ? 'text-success' : 'text-primary')} aria-hidden />
      <div><h2 className="text-lg font-semibold">{text.title}</h2><p className="text-sm">{text.body}</p></div>
    </div>
  );
}
