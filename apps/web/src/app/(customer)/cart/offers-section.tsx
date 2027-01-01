'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Sparkles, Tag, Percent, Gift, Check, X, ChevronRight, Crown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { money } from '@/lib/utils';
import { humanizeReason } from '@/lib/offer-reason';
import type { CartQuote } from './use-cart-quote';

function iconForType(type: string) {
  switch (type) {
    case 'PERCENTAGE':
      return Percent;
    case 'FIXED':
      return Tag;
    case 'BUY_X_GET_Y':
    case 'COMBO_DISCOUNT':
    case 'FREE_ITEM_ABOVE':
      return Gift;
    case 'FIRST_ORDER':
      return Sparkles;
    case 'REPEAT_CUSTOMER':
      return Crown;
    default:
      return Tag;
  }
}

export interface OffersSectionProps {
  quote: CartQuote | null;
  loading: boolean;
  /** The entered code, as stored for checkout. */
  enteredCode: string | null;
  onCode: (code: string | null) => void;
}

/** Shows the discounts of the cart's quote. It works nothing out itself. */
export function OffersSection({ quote, loading, enteredCode, onCode }: OffersSectionProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);

  const verdict = quote?.code ?? null;
  const applied = verdict?.applied ? verdict : null;
  const winners = (quote?.offerBreakdown ?? []).filter((o) => o.id !== applied?.offerId);
  const totalSaved = winners.reduce((s, o) => s + o.amountOff, 0);
  // Only what the customer can act on: an offer with a code they have not entered yet.
  const available = (quote?.offerList ?? []).filter((e) => e.result.eligible && e.offer.code && e.offer.id !== verdict?.offerId);
  const upcoming = (quote?.offerList ?? [])
    .map((entry) => ({ entry, parsed: entry.result.eligible ? null : humanizeReason(entry.result.reason) }))
    .filter((x) => x.parsed?.isUpsell)
    .slice(0, 3);

  const code = draft ?? enteredCode ?? '';
  const applying = loading && !!enteredCode;
  // Said about the stored code, until the customer types another one.
  const codeError = !loading && enteredCode && code === enteredCode && !verdict?.applied ? verdict?.message : null;
  const expanded = opened || !!enteredCode;
  const applyCode = () => {
    if (!code.trim()) return;
    onCode(code);
    setDraft(null);
  };

  const showAuto = winners.length > 0;
  const showAvailable = available.length > 0;
  const showUpcoming = upcoming.length > 0;

  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      {/* Auto-applied banner */}
      {!quote && loading ? (
        <div className="p-4 border-b">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="mt-2 h-4 w-24" />
        </div>
      ) : showAuto ? (
        <div className="relative overflow-hidden border-b bg-gradient-to-r from-success/10 via-primary/5 to-success/10 p-4">
          <div className="flex items-start gap-2">
            <div className="inline-flex items-center justify-center size-8 rounded-full bg-success/20 text-success shrink-0">
              <Sparkles className="size-4" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold uppercase tracking-wider text-success">Auto-applied</div>
              <div className="font-semibold text-sm leading-snug truncate">
                Saved {money(totalSaved)} for you!
              </div>
              <div className="mt-1 flex flex-wrap gap-1">
                {winners.map((w) => (
                  <span
                    key={w.id}
                    className="inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary border border-primary/20 px-2 py-0.5 text-[11px] font-medium"
                  >
                    <Tag className="size-3" />
                    {w.name}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Coupon code input */}
      <div className="p-4 border-b">
        {applied ? (
          <div className="flex items-center justify-between gap-2 rounded-md border border-success/30 bg-success/10 px-3 py-2">
            <div className="flex items-center gap-2 min-w-0">
              <Check className="size-4 text-success shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-success truncate">
                  {applied.freeDelivery ? <>{applied.code} applied: free delivery</> : <>{applied.code} applied — {money(applied.amountOff)} off</>}
                </div>
                {applied.name && <div className="text-[11px] text-muted-foreground truncate" translate="no">{applied.name}</div>}
              </div>
            </div>
            {/* A coupon that came by itself is not stored; checkout lets the customer take it off. */}
            {enteredCode && (
              <button
                type="button"
                className="text-muted-foreground hover:text-foreground"
                aria-label="Remove applied code"
                onClick={() => onCode(null)}
              >
                <X className="size-4" />
              </button>
            )}
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => { if (enteredCode) onCode(null); setDraft(null); setOpened(!expanded); }}
              className="w-full flex items-center justify-between gap-2 text-sm font-medium"
              aria-expanded={expanded}
            >
              <span className="inline-flex items-center gap-1.5">
                <Tag className="size-4 text-primary" /> Have a code?
              </span>
              <ChevronRight
                className={`size-4 text-muted-foreground transition-transform ${expanded ? 'rotate-90' : ''}`}
              />
            </button>
            {expanded && (
              <div className="mt-3">
                <div className="flex gap-2">
                  <Input
                    placeholder="Enter code"
                    value={code}
                    onChange={(e) => setDraft(e.target.value.toUpperCase())}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        applyCode();
                      }
                    }}
                    className="h-9 font-mono uppercase tracking-wider"
                    aria-label="Coupon code"
                  />
                  <Button size="sm" onClick={applyCode} disabled={applying || !code.trim()}>
                    {applying ? 'Applying…' : 'Apply'}
                  </Button>
                </div>
                {codeError && (
                  <div role="alert" className="mt-2 text-xs text-destructive flex items-start gap-1">
                    <X className="size-3.5 mt-0.5 shrink-0" /> {codeError}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Available to claim */}
      {showAvailable && (
        <div className="p-4 border-b">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
            Available offers
          </div>
          <ul className="space-y-2">
            {available.map((e) => {
              const Icon = iconForType(e.offer.type);
              const amt = e.result.eligible ? e.result.amountOff : 0;
              return (
                <li
                  key={e.offer.id}
                  className="flex items-start gap-2 rounded-md border bg-background p-2"
                >
                  <div className="inline-flex items-center justify-center size-7 rounded-full bg-primary/10 text-primary shrink-0">
                    <Icon className="size-3.5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium leading-snug truncate" translate="no">{e.offer.name}</div>
                    {e.offer.code && (
                      <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-mono text-muted-foreground">
                        Code: <span className="font-bold text-foreground">{e.offer.code}</span>
                      </div>
                    )}
                  </div>
                  <div className="text-xs font-semibold text-success shrink-0">
                    {money(amt)} off
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Coming up — close but not quite */}
      {showUpcoming && (
        <div className="p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
            More offers coming up
          </div>
          <ul className="space-y-2">
            {upcoming.map(({ entry, parsed }) => {
              const Icon = iconForType(entry.offer.type);
              return (
                <li
                  key={entry.offer.id}
                  className="flex items-start gap-2 rounded-md border border-dashed bg-muted/30 p-2"
                >
                  <div className="inline-flex items-center justify-center size-7 rounded-full bg-warning/15 text-warning shrink-0">
                    <Icon className="size-3.5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium leading-snug truncate" translate="no">{entry.offer.name}</div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground line-clamp-2">
                      {parsed?.msg}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Subtle subtotal hint if nothing else to show */}
      {quote && !showAuto && !showAvailable && !showUpcoming && !applied && (
        <div className="p-4 text-xs text-muted-foreground text-center">
          {!quote.signedIn
            ? <><Link href="/login?role=customer&next=/cart" className="text-primary underline">Sign in</Link> to see offers and use a code.</>
            : <>No active offers right now. Subtotal: {money(quote.subtotal)}</>}
        </div>
      )}
    </div>
  );
}
