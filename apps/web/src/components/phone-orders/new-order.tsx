'use client';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ItemCustomizeModal } from '@/app/(customer)/menu/item-customize-modal';
import { exactMoney } from '@/lib/checkout-helpers';
import type { PhoneOrderAddress, PhoneOrderCaller, PhoneOrderPastLine, PhoneOrderRow, PhoneOrderSavedAddress } from '@/lib/phone-order';
import { cn } from '@/lib/utils';
import { addressText } from './address-entry';
import { CallerStep } from './caller-step';
import { ConfirmStep } from './confirm-step';
import {
  STEPS, STEP_LABEL, addLine, comboLine, digitGroups, fromPastLines, furthestStep, itemLine, mobileDigits, needsChoices, orderInput, quoteInput, setQuantity,
  type Draft, type Menu, type MenuItem, type NewLine, type Step,
} from './draft';
import { MenuPanel } from './menu-panel';
import { OrderPanel } from './order-panel';
import { Note } from './parts';
import { PlaceStep } from './place-step';
import { useStaff } from './staff';
import { useQuote } from './use-quote';

export function NewOrder({ draft, setDraft, missing, setMissing, onOpen, onSaved }: {
  draft: Draft;
  setDraft: (f: (d: Draft) => Draft) => void;
  /** Dishes of an earlier order that could not be added; shown until staff have read it. */
  missing: string[];
  setMissing: (m: string[]) => void;
  onOpen: (row: PhoneOrderRow) => void;
  onSaved: (row: PhoneOrderRow) => void;
}) {
  const { call, place } = useStaff();
  const patch = useCallback((p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p })), [setDraft]);
  const { menu, error: menuError, reload } = useMenu(draft.branchId, draft.scheduledFor);
  const { caller, lookup, retry } = useCaller(mobileDigits(draft.phone));
  const input = useMemo(() => quoteInput(draft), [draft]);
  const quote = useQuote(input);
  const [choosing, setChoosing] = useState<MenuItem | null>(null);
  const [sheet, setSheet] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [second, setSecond] = useState<PhoneOrderRow | null>(null); // the unpaid order this number already has
  const [said, setSaid] = useState(''); // for screen readers
  const searchRef = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const step = draft.step;

  // The tick belongs to exactly what was read out: any change takes it away.
  const readOut = JSON.stringify([input, draft.lines.map((l) => l.notes), draft.notes, draft.callerName, quote.quote?.total]);
  const [agreed, setAgreed] = useState<string | null>(null);
  const confirmed = agreed === readOut;

  // The name we know, unless staff typed one.
  const filled = useRef('');
  useEffect(() => {
    if (!caller) return;
    const name = caller.name ?? '';
    const before = filled.current;
    setDraft((d) => (d.edit || (d.callerName && d.callerName !== before) ? d : { ...d, callerName: name }));
    filled.current = name;
  }, [caller, setDraft]);

  function go(to: Step) {
    setProblem(null);
    setSecond(null);
    setSheet(false);
    patch({ step: to });
    window.scrollTo({ top: 0 });
    if (to !== 'items' && to !== 'caller') requestAnimationFrame(() => heading.current?.focus());
  }

  function changePhone(phone: string) {
    // Another number is another person: never keep the address of the one before.
    setDraft((d) => (mobileDigits(d.phone) === mobileDigits(phone) ? { ...d, phone } : { ...d, phone, addressId: null, address: null, addressLine: '' }));
  }

  const chooseSaved = (a: PhoneOrderSavedAddress) => patch({ fulfillmentType: 'DELIVERY', addressId: a.id, address: null, addressLine: a.line });
  const chooseNew = useCallback((a: PhoneOrderAddress | null) => patch({ addressId: null, address: a, addressLine: a ? addressText(a) : '' }), [patch]);

  function add(line: NewLine) {
    setDraft((d) => ({ ...d, lines: addLine(d.lines, line) }));
    setSaid(`${line.quantity} ${line.name} added`);
  }

  function sameAgain(items: PhoneOrderPastLine[]) {
    if (draft.lines.length && !confirm('Replace the dishes in this order?')) return;
    const past = fromPastLines(items, menu);
    setMissing(past.missing);
    patch({ lines: past.lines, step: 'place' });
    window.scrollTo({ top: 0 });
  }

  /** Why this step is not finished, or null. */
  function unfinished(): string | null {
    const q = quote.quote;
    if (step === 'caller') return !mobileDigits(draft.phone) ? 'Enter the customer’s 10-digit mobile number.' : !draft.callerName.trim() ? 'Ask for the customer’s name.' : null;
    if (step === 'place') {
      if (!draft.fulfillmentType) return 'Choose pickup or delivery.';
      if (draft.fulfillmentType === 'PICKUP') return null;
      if (!input) return 'Choose or add the delivery address.';
      if (quote.updating) return 'Checking the delivery area. One moment.';
      // A failed check does not hold up the call: the last step prices the order again and cannot be passed without it.
      return !quote.error && q?.serviceable === false ? 'You do not deliver to this address. Offer pickup, or check the pin.' : null;
    }
    if (!draft.lines.length) return 'Add at least one dish.';
    if (step === 'items') return null;
    if (quote.error) return quote.error;
    if (!q || quote.updating) return 'Checking the price. One moment.';
    if (q.minOrderShort > 0 || q.problems.length) return 'Fix the points above first.';
    return confirmed ? null : 'Read the order to the customer, then tick “Customer confirmed”.';
  }

  async function next(allowSecond = false) {
    if (saving) return;
    // A draft from before a reload can be on a step it is not ready for.
    const reach = furthestStep(draft);
    if (STEPS.indexOf(reach) < STEPS.indexOf(step)) return go(reach);
    const why = unfinished();
    setProblem(why);
    setSecond(null);
    if (why) return;
    if (step !== 'confirm') return go(STEPS[STEPS.indexOf(step) + 1]);
    setSaving(true);
    const r = await call<{ phoneOrder: PhoneOrderRow }>(draft.edit ? `/api/admin/phone-orders/${draft.edit.id}` : '/api/admin/phone-orders', { method: draft.edit ? 'PUT' : 'POST', body: { ...orderInput(draft), allowSecond: allowSecond || undefined } });
    setSaving(false);
    if (r.ok) return onSaved(r.data.phoneOrder);
    setSecond(r.phoneOrder ?? null);
    setProblem(r.status === 0 ? 'The connection dropped, so the order may already be saved. It is safe to press the button again.' : r.error);
  }

  const latestNext = useRef(next);
  latestNext.current = next;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      const at = e.target as HTMLElement;
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || at.closest('#po-phone, #po-name'))) {
        e.preventDefault();
        void latestNext.current();
      } else if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !at.closest('input, textarea, select, [contenteditable]') && searchRef.current) {
        e.preventDefault();
        searchRef.current.focus();
        searchRef.current.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The shared size window does not take the focus itself; the page behind it is inert meanwhile.
  useEffect(() => {
    if (choosing) document.querySelector<HTMLElement>('[role="dialog"] input:not(:disabled), [role="dialog"] button')?.focus();
  }, [choosing]);
  const closeChoices = useCallback(() => {
    setChoosing(null);
    // On a phone this would open the keyboard over the menu.
    if (window.matchMedia('(pointer: fine)').matches) requestAnimationFrame(() => searchRef.current?.focus());
  }, []);

  const count = draft.lines.reduce((n, l) => n + l.quantity, 0);
  const total = quote.quote && !quote.error ? exactMoney(quote.quote.total) : null;
  const primary = step === 'confirm' ? (draft.edit ? 'Save the changes' : 'Save and get the link') : 'Continue';
  const order = (
    <OrderPanel
      lines={draft.lines}
      notes={draft.notes}
      quote={quote}
      onQuantity={(key, n) => setDraft((d) => ({ ...d, lines: setQuantity(d.lines, key, n) }))}
      onNote={(key, notes) => setDraft((d) => ({ ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, notes } : l)) }))}
      onNotes={(notes) => patch({ notes })}
    />
  );
  const button = (className: string) => (
    <Button type="button" className={cn('h-14 text-base', className)} disabled={saving} onClick={() => void next()}>
      {saving && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden />}{saving ? 'Saving…' : primary}
    </Button>
  );

  const problemNote = (className: string) => problem && (
    <Note tone="bad" role="alert" className={className}>
      {problem}
      {second && (
        <>
          <span className="mt-1 block">{second.code}, {exactMoney(second.total)}: {second.itemsSummary}</span>
          <span className="mt-3 flex flex-wrap gap-2">
            <Button type="button" className="h-11" onClick={() => onOpen(second)}>Open {second.code}</Button>
            <Button type="button" variant="outline" className="h-11" disabled={saving} onClick={() => void next(true)}>Save as a second order</Button>
          </span>
        </>
      )}
    </Note>
  );

  return (
    <>
      <div inert={!!choosing} className="pb-36 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(300px,360px)] lg:items-start lg:gap-6 lg:pb-6">
        <div className="min-w-0 space-y-5">
          <nav aria-label="Steps">
            <ol className="flex flex-wrap items-center gap-1 text-sm">
              {STEPS.map((s, i) => {
                const open = i <= STEPS.indexOf(furthestStep(draft));
                return (
                  <li key={s} className={cn('flex items-center', s !== step && 'max-sm:hidden')}>
                    {i > 0 && <ChevronRight className="mx-1 size-4 text-muted-foreground max-sm:hidden" aria-hidden />}
                    <button
                      type="button"
                      disabled={!open || s === step}
                      aria-current={s === step ? 'step' : undefined}
                      onClick={() => go(s)}
                      className={cn('min-h-11 rounded-full px-3', s === step ? 'bg-primary/10 font-semibold text-primary' : open ? 'hover:bg-accent' : 'text-muted-foreground')}
                    >
                      <span className="sm:hidden">Step {i + 1} of {STEPS.length}: </span>{STEP_LABEL[s]}
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>
          {/* On a phone the bar at the bottom covers the way forward; this is the way back. */}
          {step !== 'caller' && (
            <button type="button" onClick={() => go(STEPS[STEPS.indexOf(step) - 1])} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary hover:underline">
              <ChevronLeft className="size-4" aria-hidden /> Back to {STEP_LABEL[STEPS[STEPS.indexOf(step) - 1]].toLowerCase()}
            </button>
          )}
          <h2 ref={heading} tabIndex={-1} className="sr-only">{STEP_LABEL[step]}</h2>
          {missing.length > 0 && (
            <Note tone="warn" role="alert" className="flex flex-wrap items-center justify-between gap-2">
              <span><b>Not available today, so not added:</b> {missing.join(', ')}. Tell the customer.</span>
              <Button type="button" variant="outline" className="h-11" onClick={() => setMissing([])}>OK</Button>
            </Note>
          )}

          {step === 'caller' && (draft.edit ? (
            <Note><b>{draft.callerName}, {digitGroups(draft.phone)}</b><br />The number of an order cannot be changed. To use another number, cancel {draft.edit.code} and start again.</Note>
          ) : (
            <CallerStep
              draft={draft} caller={caller} lookup={lookup} onRetry={retry} onPhone={changePhone} onName={(callerName) => patch({ callerName })}
              onAddress={(a) => { chooseSaved(a); go('place'); }} onSameAgain={sameAgain} onOpen={onOpen}
            />
          ))}
          {step === 'place' && (
            <PlaceStep
              draft={draft} menu={menu} saved={caller?.addresses ?? []} quote={quote} onSaved={chooseSaved} onNew={chooseNew}
              onType={(fulfillmentType) => patch({ fulfillmentType })}
              onWhen={(scheduledFor) => patch({ scheduledFor, expiresInMin: scheduledFor ? draft.expiresInMin : Math.min(draft.expiresInMin, 60) })}
            />
          )}
          {step === 'items' && (
            <MenuPanel
              menu={menu} error={menuError} lines={draft.lines} searchRef={searchRef} onRetry={reload}
              onItem={(i) => (needsChoices(i) ? setChoosing(i) : add(itemLine(i)))} onCombo={(c) => add(comboLine(c))}
              onQuantity={(key, n) => setDraft((d) => ({ ...d, lines: setQuantity(d.lines, key, n) }))}
            />
          )}
          {step === 'confirm' && (
            <ConfirmStep
              draft={draft} quote={quote} branchName={place ?? menu?.branch.name ?? 'the restaurant'} confirmed={confirmed}
              onConfirmed={(v) => { setAgreed(v ? readOut : null); setProblem(null); }} onExpiry={(expiresInMin) => patch({ expiresInMin })}
            />
          )}
          {problemNote('lg:hidden')}
        </div>

        <aside aria-label="The order" className="hidden rounded-2xl border bg-card p-4 lg:block">
          <h3 className="font-semibold">{draft.edit ? `Changing ${draft.edit.code}` : 'The order'}</h3>
          <p className="mb-3 mt-1 break-words text-sm text-muted-foreground">
            {/* Each part is its own text, so that each is translated. */}
            {[
              draft.callerName && <span translate="no">{draft.callerName}</span>,
              draft.phone && <span>{digitGroups(draft.phone)}</span>,
              draft.fulfillmentType === 'DELIVERY' ? <span>Delivery to <span translate="no">{draft.addressLine || '…'}</span></span> : draft.fulfillmentType && <span>Pickup</span>,
            ].filter(Boolean).map((part, i) => <Fragment key={i}>{i > 0 && ', '}{part}</Fragment>)}
            {!draft.callerName && !draft.phone && !draft.fulfillmentType && 'Start with the number.'}
          </p>
          <div className="max-h-[calc(100dvh-26rem)] min-h-40 overflow-y-auto pr-1">{order}</div>
          {problemNote('mt-3')}
          {button('mt-3 w-full')}
        </aside>

        <div className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t bg-background md:left-[240px] lg:hidden">
          {place && <p className="break-words px-3 pt-2 text-sm">Order for <b>{place}</b></p>}
          <div className="flex items-center gap-2 p-3">
            {count > 0 && (
              <Button type="button" variant="outline" className="h-14 flex-col gap-0 px-4" onClick={() => setSheet(true)}>
                <span className="text-xs">See order ({count})</span>
                <span className="font-bold tabular-nums">{total ?? '…'}</span>
              </Button>
            )}
            {button('min-w-0 flex-1 px-3')}
          </div>
        </div>
      </div>

      <Dialog open={sheet} onOpenChange={setSheet}>
        <DialogContent className="lg:hidden">
          <DialogHeader>
            <DialogTitle>The order</DialogTitle>
            <DialogDescription>{place && `Order for ${place}. `}Change quantities and add notes.</DialogDescription>
          </DialogHeader>
          {order}
          <Button type="button" className="h-12" onClick={() => setSheet(false)}>Done</Button>
        </DialogContent>
      </Dialog>

      {choosing && <ItemCustomizeModal item={choosing} open onClose={closeChoices} onConfirm={(sel) => { add(itemLine(choosing, sel)); closeChoices(); }} />}
      <p aria-live="polite" className="sr-only">{said}</p>
    </>
  );
}

function useMenu(branchId: string, scheduledFor: string | null) {
  const { call } = useStaff();
  const [state, setState] = useState<{ branchId: string; menu: Menu | null; error: string | null } | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    void call<Menu>(`/api/admin/phone-orders/menu?${new URLSearchParams({ branchId, ...(scheduledFor ? { scheduledFor } : {}) })}`, { signal: stop.signal }).then((r) => {
      if (!stop.signal.aborted) setState({ branchId, menu: r.ok ? r.data : null, error: r.ok ? null : r.error });
    });
    return () => stop.abort();
  }, [call, branchId, scheduledFor, tries]);
  const mine = state?.branchId === branchId ? state : null;
  return { menu: mine?.menu ?? null, error: mine?.error ?? null, reload: () => { setState(null); setTries((n) => n + 1); } };
}

/** What this restaurant knows about a complete number. The number travels in the body, never in the address. */
function useCaller(digits: string | null) {
  const { call } = useStaff();
  const [state, setState] = useState<{ digits: string; caller: PhoneOrderCaller | null; error: string | null } | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!digits) return;
    const stop = new AbortController();
    void call<PhoneOrderCaller>('/api/admin/phone-orders/caller', { body: { phone: `+91${digits}` }, signal: stop.signal }).then((r) => {
      if (!stop.signal.aborted) setState({ digits, caller: r.ok ? r.data : null, error: r.ok ? null : r.error });
    });
    return () => stop.abort();
  }, [call, digits, tries]);
  const mine = digits && state?.digits === digits ? state : null;
  return {
    caller: mine?.caller ?? null,
    lookup: { loading: !!digits && !mine, error: mine?.error ?? null },
    retry: () => { setState(null); setTries((n) => n + 1); },
  };
}
