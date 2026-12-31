'use client';
import { Loader2, Volume2 } from 'lucide-react';
import { EXPIRY_CHOICES, SCHEDULED_EXPIRY_MIN } from '@/lib/phone-order';
import { readBack, type Draft } from './draft';
import { Problems } from './order-panel';
import { Choice, Note } from './parts';
import type { QuoteState } from './use-quote';

export function ConfirmStep({ draft, quote, branchName, confirmed, onConfirmed, onExpiry }: {
  draft: Draft;
  quote: QuoteState;
  branchName: string;
  confirmed: boolean;
  onConfirmed: (v: boolean) => void;
  onExpiry: (minutes: number) => void;
}) {
  const ready = quote.quote && !quote.updating && !quote.error;
  const text = ready && readBack(draft, quote.quote!, branchName);

  return (
    <div className="space-y-6">
      <section aria-labelledby="po-read" className="rounded-2xl border-2 border-primary/40 bg-card p-4 sm:p-6">
        <h3 id="po-read" className="flex items-center gap-2 font-semibold text-primary"><Volume2 className="size-5" aria-hidden /> Read this to the customer</h3>
        {text ? (
          <div className="mt-3 space-y-2 text-lg leading-relaxed">
            {text.before.map((s) => <p key={s}>{s}</p>)}
            <ul className="list-disc space-y-1 pl-6 font-semibold">{text.dishes.map((s, i) => <li key={i}>{s}</li>)}</ul>
            {text.after.map((s) => <p key={s}>{s}</p>)}
          </div>
        ) : quote.error ? (
          <Note tone="bad" role="alert" className="mt-3">
            Could not work out the price. {quote.error}{' '}
            <button type="button" className="min-h-11 font-semibold underline" onClick={quote.retry}>Try again</button>
          </Note>
        ) : (
          <p role="status" className="mt-3 flex items-center gap-2 text-muted-foreground"><Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> Checking the price…</p>
        )}
        <label className="mt-4 flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border bg-background px-4 text-base font-semibold has-[:checked]:border-success has-[:checked]:bg-success/10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
          <input type="checkbox" checked={confirmed} disabled={!ready} onChange={(e) => onConfirmed(e.target.checked)} className="size-6 accent-[hsl(var(--success))]" />
          Customer confirmed
        </label>
      </section>

      {ready && <Problems quote={quote} />}

      <fieldset>
        <legend className="font-semibold">How long can they pay?</legend>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[...EXPIRY_CHOICES, ...(draft.scheduledFor ? [SCHEDULED_EXPIRY_MIN] : [])].map((m) => (
            <Choice key={m} name="po-expiry" checked={draft.expiresInMin === m} onSelect={() => onExpiry(m)}>{m === 120 ? '2 hours' : `${m} min`}</Choice>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
