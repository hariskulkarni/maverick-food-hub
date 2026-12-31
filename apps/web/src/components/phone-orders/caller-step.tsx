'use client';
import { useEffect, useRef, useState } from 'react';
import { Loader2, MapPin, RotateCcw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { exactMoney } from '@/lib/checkout-helpers';
import type { PhoneOrderCaller, PhoneOrderPastLine, PhoneOrderRow, PhoneOrderSavedAddress } from '@/lib/phone-order';
import { fmtDate } from '@/lib/utils';
import { digitGroups, mobileDigits, type Draft } from './draft';
import { Note } from './parts';

export function CallerStep({ draft, caller, lookup, onPhone, onName, onAddress, onSameAgain, onOpen, onRetry }: {
  draft: Draft;
  caller: PhoneOrderCaller | null;
  lookup: { loading: boolean; error: string | null };
  onPhone: (v: string) => void;
  onName: (v: string) => void;
  onAddress: (a: PhoneOrderSavedAddress) => void;
  onSameAgain: (items: PhoneOrderPastLine[]) => void;
  onOpen: (row: PhoneOrderRow) => void;
  onRetry: () => void;
}) {
  const digits = mobileDigits(draft.phone);
  const [left, setLeft] = useState(false); // complain about the number only after they have left the field
  const nameRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const askedFor = useRef<string | null>(digits);

  // A complete number moves on to the name, once, so nobody has to reach for the next field.
  useEffect(() => {
    if (!digits || !caller || askedFor.current === digits) return;
    askedFor.current = digits;
    if (document.activeElement === phoneRef.current && !draft.callerName) nameRef.current?.focus();
  }, [digits, caller, draft.callerName]);

  const open = caller?.openPhoneOrder;
  return (
    <div className="space-y-5">
      <div>
        <Label htmlFor="po-phone" className="text-base font-semibold">Customer’s mobile number</Label>
        <div className="relative mt-2">
          <Input
            id="po-phone"
            ref={phoneRef}
            type="tel"
            inputMode="tel"
            autoComplete="off"
            autoFocus
            placeholder="98765 43210"
            value={draft.phone}
            onChange={(e) => onPhone(e.target.value)}
            onBlur={() => setLeft(true)}
            aria-invalid={left && !!draft.phone && !digits}
            aria-describedby="po-phone-help"
            className="h-16 pr-14 text-2xl font-semibold tabular-nums tracking-wide"
          />
          {draft.phone && (
            <button
              type="button"
              aria-label="Clear the number"
              onClick={() => { onPhone(''); phoneRef.current?.focus(); }}
              className="absolute right-2 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:bg-accent"
            >
              <X className="size-5" aria-hidden />
            </button>
          )}
        </div>
        <p id="po-phone-help" role="status" className="mt-2 flex min-h-5 items-center gap-2 text-sm text-muted-foreground">
          {lookup.loading ? (
            <><Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> Looking for earlier orders…</>
          ) : left && draft.phone && !digits ? (
            <span className="text-destructive">Enter a 10-digit mobile number.</span>
          ) : digits && caller ? (
            <span className="text-foreground">{digitGroups(digits)}: {caller.known ? 'has ordered from you before.' : 'no earlier orders with you.'}</span>
          ) : (
            'Type it or paste it. Spaces and +91 are fine.'
          )}
        </p>
        {lookup.error && (
          <Note tone="warn" role="alert" className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <span>Could not check earlier orders. {lookup.error} You can still take the order.</span>
            <Button type="button" variant="outline" className="h-11" onClick={onRetry}>Try again</Button>
          </Note>
        )}
      </div>

      {open && open.id !== draft.edit?.id && (
        <Note tone="warn" className="flex flex-wrap items-center justify-between gap-3">
          <span><b>This number already has an unpaid order.</b><br />{open.code}, {exactMoney(open.total)}: {open.itemsSummary}</span>
          <Button type="button" className="h-11" onClick={() => onOpen(open)}>Open {open.code}</Button>
        </Note>
      )}

      <div>
        <Label htmlFor="po-name" className="text-base font-semibold">Customer’s name</Label>
        <Input id="po-name" ref={nameRef} autoComplete="off" autoCapitalize="words" maxLength={60} value={draft.callerName} onChange={(e) => onName(e.target.value)} className="mt-2 h-12 text-base" />
      </div>

      {!!caller?.recentOrders.length && (
        <section aria-labelledby="po-recent">
          <h3 id="po-recent" className="font-semibold">Recent orders</h3>
          <ul className="mt-2 space-y-2">
            {caller.recentOrders.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3">
                <div className="min-w-0 flex-1 basis-48">
                  <div className="text-sm font-medium">{o.items.map((i) => `${i.quantity} ${i.name}`).join(', ')}</div>
                  <div className="text-xs text-muted-foreground">{fmtDate(o.placedAt, { day: 'numeric', month: 'short', year: 'numeric' })}, {exactMoney(o.total)}</div>
                </div>
                <Button type="button" variant="outline" className="h-11" onClick={() => onSameAgain(o.items)} aria-label={`Same again: ${o.items.map((i) => i.name).join(', ')}`}>
                  <RotateCcw aria-hidden /> Same again
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!!caller?.addresses.length && (
        <section aria-labelledby="po-saved">
          <h3 id="po-saved" className="font-semibold">Deliver to a saved address</h3>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {caller.addresses.map((a) => (
              <li key={a.id}>
                <button type="button" onClick={() => onAddress(a)} className="flex min-h-14 w-full items-start gap-2 rounded-xl border bg-card p-3 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                  <span className="min-w-0"><b className="block">{a.label}</b><span className="break-words text-muted-foreground">{a.line}</span></span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
