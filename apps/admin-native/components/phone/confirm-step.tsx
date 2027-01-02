import { Button, Card, Txt } from '@/components/ui';
import { Note, Segments, Tick } from '@/components/menu/parts';
import { EXPIRY_CHOICES, readBack, SCHEDULED_EXPIRY_MIN, type Draft } from '@/lib/phone-order';
import { Totals } from './parts';
import type { QuoteState } from './use';

export function ConfirmStep({ draft, quote, branchName, confirmed, onConfirmed, onExpiry }: {
  draft: Draft; quote: QuoteState; branchName: string; confirmed: boolean; onConfirmed: (v: boolean) => void; onExpiry: (minutes: number) => void;
}) {
  const ready = !!quote.quote && !quote.updating && !quote.error;
  const text = ready ? readBack(draft, quote.quote!, branchName) : null;
  return (
    <>
      <Card>
        <Txt v="heading" color="primary" accessibilityRole="header">Read this to the customer</Txt>
        {text ? (
          <>
            {text.before.map((s) => <Txt key={s} style={{ fontSize: 17, lineHeight: 26 }}>{s}</Txt>)}
            {text.dishes.map((s, i) => <Txt key={i} v="heading" translate="no">{`•  ${s}`}</Txt>)}
            {text.after.map((s) => <Txt key={s} style={{ fontSize: 17, lineHeight: 26 }}>{s}</Txt>)}
          </>
        ) : quote.error ? (
          <>
            <Note tone="danger">{`Could not work out the price. ${quote.error}`}</Note>
            <Button kind="outline" icon="refresh" title="Try again" onPress={quote.retry} />
          </>
        ) : <Txt color="muted" accessibilityLiveRegion="polite">Checking the price…</Txt>}
      </Card>
      {text && <Card tone={confirmed ? 'success' : undefined}><Tick title="Customer confirmed" on={confirmed} onPress={() => onConfirmed(!confirmed)} /></Card>}
      {ready && <Card><Totals quote={quote} /></Card>}
      <Segments label="How long can they pay?" value={draft.expiresInMin} onChange={onExpiry}
        options={[...EXPIRY_CHOICES, ...(draft.scheduledFor ? [SCHEDULED_EXPIRY_MIN] : [])].map((m) => ({ id: m as number, label: m === 120 ? '2 hours' : `${m} min` }))} />
      <Note tone="info">The button below saves the order and sends the payment link to the customer, if automatic messages are set up for this restaurant. If not, you send it on the next page.</Note>
    </>
  );
}
