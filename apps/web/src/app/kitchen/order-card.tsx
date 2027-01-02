'use client';
import { AlertTriangle, Gift } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { istDayKey, istTodayKey } from '@/lib/ist';
import { cn, fmtDate } from '@/lib/utils';
import { orderAge, type ScreenSettings } from '@/lib/kitchen-settings';
import { KotLine } from './kot-line';
import { TestBadge } from '@/components/test-mode';

/** Grows the whole card, buttons included. Browsers without `zoom` show the normal size. */
const ZOOM = { S: 0.9, M: undefined, L: 1.2, XL: 1.45 };

/** One order on the kitchen board, also shown as the live preview in the Storefront CMS. */
export function OrderCard({ order: o, now, screen, isNew, accent, accentBorder, children }: {
  order: any;
  now: number;
  screen: ScreenSettings;
  /** Still waiting for someone to accept or acknowledge it. */
  isNew: boolean;
  accent?: string;
  /** Left colour accent: ties the card to its kitchen on the consolidated group board. */
  accentBorder?: boolean;
  /** The action buttons. */
  children: React.ReactNode;
}) {
  // RECEIVED cards count from placedAt, the others from the moment they were accepted.
  const startedAt = o.acceptedAt ? new Date(o.acceptedAt).getTime() : new Date(o.placedAt).getTime();
  const min = Math.max(0, Math.floor((now - startedAt) / 60_000));
  const age = orderAge(o, min, screen);
  return (
    <Card
      className={cn(
        age === 'red' && 'border-destructive ring-2 ring-destructive/30',
        age === 'yellow' && 'border-warning ring-2 ring-warning/40',
        isNew && screen.flashNew && 'ring-4 ring-primary/50 motion-safe:animate-new-order',
      )}
      style={{ zoom: ZOOM[screen.textSize], ...(accentBorder && accent ? { borderLeftColor: accent, borderLeftWidth: 4 } : {}) }}
    >
      <CardContent className="p-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="font-mono font-semibold text-base">{o.code} <TestBadge code={o.code} /></div>
            {screen.showCustomer && <div className="text-xs text-muted-foreground" translate="no">{o.customer.name}</div>}
          </div>
          <div className={cn('shrink-0 whitespace-nowrap text-sm font-medium', age === 'red' && 'text-destructive', age === 'yellow' && 'rounded bg-warning px-1.5 text-warning-foreground')}>
            {age !== 'ok' && <AlertTriangle className="inline size-4 mr-1" />}
            {min}m
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {o._label && (
            <Badge
              variant="secondary"
              className="font-medium"
              style={accent ? { backgroundColor: `${accent}1A`, color: accent, borderColor: `${accent}40` } : undefined}
            >
              {o._label.restaurantName}
            </Badge>
          )}
          <FulfillmentBadge type={o.fulfillmentType} />
          {o.scheduledFor && (
            <Badge variant="muted">🕒 {fmtSlot(o.scheduledFor)}</Badge>
          )}
          {o.fulfillmentType === 'DINE_IN' && o.reservation?.table?.name && (
            <Badge variant="muted">Table {o.reservation.table.name}</Badge>
          )}
          {o.fulfillmentType === 'PICKUP' && o.pickupCode && (
            <Badge variant="muted" className="font-mono">Code {o.pickupCode}</Badge>
          )}
          {(() => {
            const gift = (o.items ?? []).find((i: any) => i.isFreebie);
            return gift ? (
              <Badge variant="muted" className="text-success">
                <Gift className="size-3 mr-1" /> Free: {gift.name}
              </Badge>
            ) : null;
          })()}
        </div>
        <ul className="mt-3 text-sm space-y-1">
          {o.items.map((i: any) => (
            <KotLine
              key={i.id}
              name={i.name}
              quantity={i.quantity}
              comboBreakdown={i.comboBreakdown}
              selectedVariantName={i.selectedVariantName}
              modifiersSummary={i.modifiersSummary}
              notes={i.notes}
            />
          ))}
        </ul>
        {o.customerNotes && <p className="mt-2 text-xs text-warning bg-warning/10 rounded p-2">⚠ {o.customerNotes}</p>}
        <div className="mt-3 flex flex-wrap gap-2">{children}</div>
      </CardContent>
    </Card>
  );
}

/** Fulfillment type pill — DELIVERY is the default and shown for parity. */
function FulfillmentBadge({ type }: { type?: string | null }) {
  const map: Record<string, string> = {
    DELIVERY: '🛵 Delivery',
    PICKUP: '🥡 Pickup',
    DINE_IN: '🍽️ Dine-in'
  };
  return <Badge variant="muted">{map[type ?? 'DELIVERY'] ?? '🛵 Delivery'}</Badge>;
}

/** Format a scheduled slot as a short local time, e.g. "Scheduled 7:30 PM". */
function fmtSlot(iso: string): string {
  const sameDay = istDayKey(new Date(iso)) === istTodayKey();
  const time = fmtDate(iso, { hour: 'numeric', minute: '2-digit' });
  return sameDay ? `Scheduled ${time}` : `Scheduled ${fmtDate(iso, { day: 'numeric', month: 'short' })} ${time}`;
}
