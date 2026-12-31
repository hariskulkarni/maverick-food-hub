'use client';
import { useState } from 'react';
import { Bike, Loader2, ShoppingBag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { exactMoney } from '@/lib/checkout-helpers';
import { istInputToDate, istInputValue } from '@/lib/ist';
import type { PhoneOrderAddress, PhoneOrderSavedAddress } from '@/lib/phone-order';
import { AddressEntry } from './address-entry';
import type { Draft, Menu } from './draft';
import { Choice, Note } from './parts';
import type { QuoteState } from './use-quote';

const QUARTER = 15 * 60_000;
/** An hour from now, on a quarter of an hour. */
const inAnHour = () => new Date(Math.ceil((Date.now() + 4 * QUARTER) / QUARTER) * QUARTER).toISOString();

export function PlaceStep({ draft, menu, saved, quote, onType, onWhen, onSaved, onNew }: {
  draft: Draft;
  menu: Menu | null;
  saved: PhoneOrderSavedAddress[];
  quote: QuoteState;
  onType: (t: 'PICKUP' | 'DELIVERY') => void;
  onWhen: (iso: string | null) => void;
  onSaved: (a: PhoneOrderSavedAddress) => void;
  onNew: (a: PhoneOrderAddress | null) => void;
}) {
  // An order being changed can have an address that is not in the caller's list.
  const list = draft.addressId && !saved.some((a) => a.id === draft.addressId)
    ? [{ id: draft.addressId, label: 'This order', line: draft.addressLine, lat: null, lng: null }, ...saved]
    : saved;
  const [adding, setAdding] = useState(!draft.addressId && (!!draft.address || !list.length));
  const newAddress = adding || !list.length;

  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="text-base font-semibold">How does the customer get the order?</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <Choice name="po-type" checked={draft.fulfillmentType === 'PICKUP'} disabled={menu?.branch.pickup === false} onSelect={() => onType('PICKUP')} className="min-h-16">
            <span className="flex items-center gap-2 text-base font-semibold"><ShoppingBag className="size-5" aria-hidden /> Pickup</span>
            <span className="text-muted-foreground">{menu?.branch.pickup === false ? 'Turned off for this branch' : 'The customer comes to you'}</span>
          </Choice>
          <Choice name="po-type" checked={draft.fulfillmentType === 'DELIVERY'} disabled={menu?.branch.delivery === false} onSelect={() => onType('DELIVERY')} className="min-h-16">
            <span className="flex items-center gap-2 text-base font-semibold"><Bike className="size-5" aria-hidden /> Delivery</span>
            <span className="text-muted-foreground">{menu?.branch.delivery === false ? 'Turned off for this branch' : 'A rider brings it'}</span>
          </Choice>
        </div>
      </fieldset>

      <fieldset>
        <legend className="font-semibold">When?</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <Choice name="po-when" checked={!draft.scheduledFor} onSelect={() => onWhen(null)}>As soon as possible</Choice>
          <Choice name="po-when" checked={!!draft.scheduledFor} onSelect={() => onWhen(inAnHour())}>At a set time</Choice>
        </div>
        {draft.scheduledFor && (
          <div className="mt-2">
            <Label htmlFor="po-time">Date and time</Label>
            <Input
              id="po-time"
              type="datetime-local"
              value={istInputValue(draft.scheduledFor)}
              onChange={(e) => { if (e.target.value) onWhen(istInputToDate(e.target.value).toISOString()); }}
              className="mt-1 h-12 text-base"
            />
          </div>
        )}
      </fieldset>

      {draft.fulfillmentType === 'DELIVERY' && (
        <>
          <div aria-live="polite"><AreaCheck draft={draft} quote={quote} /></div>
          {!!list.length && (
            <fieldset>
              <legend className="font-semibold">Where to?</legend>
              <div className="mt-2 grid gap-2">
                {list.map((a) => (
                  <Choice key={a.id} name="po-address" checked={!newAddress && draft.addressId === a.id} onSelect={() => { setAdding(false); onSaved(a); }}>
                    <b className="block">{a.label}</b>
                    <span className="break-words text-muted-foreground">{a.line}</span>
                  </Choice>
                ))}
                <Choice name="po-address" checked={newAddress} onSelect={() => { setAdding(true); onNew(null); }}><b>A new address</b></Choice>
              </div>
            </fieldset>
          )}
          {newAddress && <AddressEntry value={draft.address} onChange={onNew} />}
        </>
      )}
    </div>
  );
}

function AreaCheck({ draft, quote }: { draft: Draft; quote: QuoteState }) {
  if (!draft.addressId && !draft.address) {
    return <Note>Add the street and put the pin on the map to see whether you deliver there.</Note>;
  }
  if (quote.error) {
    return (
      <Note tone="bad" className="flex flex-wrap items-center justify-between gap-2">
        <span>Could not check the area. {quote.error}</span>
        <Button type="button" variant="outline" className="h-11" onClick={quote.retry}>Try again</Button>
      </Note>
    );
  }
  if (!quote.quote || quote.updating) {
    return <Note className="flex items-center gap-2"><Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> Checking the delivery area…</Note>;
  }
  const q = quote.quote;
  if (q.serviceable === false) return <Note tone="bad"><b>You do not deliver there.</b> {q.problems.join(' ')} Offer pickup, or check the pin.</Note>;
  const facts = [q.distanceKm != null && `${q.distanceKm.toFixed(1)} km away`, q.delivery > 0 ? `delivery ${exactMoney(q.delivery)}` : 'free delivery', q.etaMin && `about ${q.etaMin} minutes`];
  return <Note tone="good"><b>You deliver there.</b> {facts.filter(Boolean).join(', ')}.</Note>;
}
