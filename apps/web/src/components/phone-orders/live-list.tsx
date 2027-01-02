'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Clock, Pencil, Phone, PhoneCall, Send, X } from 'lucide-react';
import { toast } from 'sonner';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { FULFILLMENT_LABEL } from '@/lib/kot';
import { exactMoney } from '@/lib/checkout-helpers';
import { payByTime, type PhoneOrderRow, type PhoneOrderStage } from '@/lib/phone-order';
import { STATUS_LABELS, cn } from '@/lib/utils';
import { clock, msLeft, useNow } from './countdown';
import { digitGroups, isWaiting, shouldCall, whenText } from './draft';
import { useStaff } from './staff';
import { TestBadge } from '@/components/test-mode';

const STAGE: Record<PhoneOrderStage, { label: string; tone: BadgeProps['variant'] }> = {
  NOT_SENT: { label: 'Not sent', tone: 'secondary' },
  SENT: { label: 'Sent', tone: 'secondary' },
  OPENED: { label: 'Opened', tone: 'default' },
  PAYING: { label: 'Paying', tone: 'default' },
  PAID: { label: 'Paid, in the kitchen', tone: 'success' },
  EXPIRED: { label: 'Expired', tone: 'muted' },
  CANCELLED: { label: 'Cancelled', tone: 'muted' },
  NOT_MINE: { label: 'Customer said it is not theirs', tone: 'destructive' },
};

export function LiveList({ rows, empty, skew, onRow, onSend, onEdit }: {
  rows: PhoneOrderRow[];
  empty: { title: string; description: string };
  skew: number;
  onRow: (r: PhoneOrderRow) => void;
  onSend: (r: PhoneOrderRow) => void;
  onEdit: (r: PhoneOrderRow) => void;
}) {
  const now = useNow(skew, rows.some(isWaiting));
  if (!rows.length) return <EmptyState icon={PhoneCall} {...empty} />;
  return (
    <ul className="grid gap-3 xl:grid-cols-2">
      {rows.map((r) => <RowCard key={r.id} row={r} now={now} onRow={onRow} onSend={onSend} onEdit={onEdit} />)}
    </ul>
  );
}

function RowCard({ row, now, onRow, onSend, onEdit }: { row: PhoneOrderRow; now: number; onRow: (r: PhoneOrderRow) => void; onSend: (r: PhoneOrderRow) => void; onEdit: (r: PhoneOrderRow) => void }) {
  const { call, place } = useStaff();
  const [busy, setBusy] = useState(false);
  const waiting = isWaiting(row);
  const left = msLeft(row.expiresAt, now);
  const urgent = shouldCall(row, now);
  const stage = STAGE[row.stage];

  async function act(path: 'extend' | 'cancel') {
    setBusy(true);
    const r = await call<{ phoneOrder: PhoneOrderRow }>(`/api/admin/phone-orders/${row.id}/${path}`, { body: {} });
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    onRow(r.data.phoneOrder);
    toast.success(path === 'cancel' ? `${row.code} is cancelled.` : `The link for ${row.code} works until ${payByTime(new Date(r.data.phoneOrder.expiresAt))}.`);
  }

  return (
    <li className={cn('rounded-2xl border bg-card p-4', urgent && 'border-warning bg-warning/5')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <b className="text-base">{row.callerName}</b>
            <Badge variant={stage.tone} className="text-foreground">{stage.label}</Badge>
            <TestBadge code={row.code} />
          </div>
          <div className="mt-0.5 text-sm tabular-nums text-muted-foreground">{digitGroups(row.phone)}, {row.code}</div>
        </div>
        <div className="shrink-0 text-right">
          <div className="font-bold tabular-nums">{exactMoney(row.total)}</div>
          {waiting && row.stage !== 'PAYING' && (
            <div className={cn('text-sm tabular-nums', urgent ? 'font-bold' : 'text-muted-foreground')}>{left > 0 ? `${clock(left)} left` : 'Time is up'}</div>
          )}
        </div>
      </div>
      <p className="mt-2 break-words text-sm">{FULFILLMENT_LABEL[row.fulfillmentType] ?? row.fulfillmentType}: {row.itemsSummary}</p>
      {row.scheduledFor && <p className="mt-1 text-sm">For {whenText(row.scheduledFor)}</p>}
      {(row.stage === 'PAID' || row.refund) && (
        <p className="mt-1 text-sm">{STATUS_LABELS[row.orderStatus] ?? row.orderStatus}. <Link href={place ? `/platform/orders?q=${encodeURIComponent(row.code)}` : `/admin/orders/${row.orderId}`} className="inline-flex min-h-11 items-center font-medium text-primary underline">Open the order</Link></p>
      )}
      <p className="mt-1 text-sm text-muted-foreground">Taken by {row.takenBy.name}{row.takenBy.role === 'ADMIN_ASSIST' && ', admin assistant'}</p>
      {waiting && row.text === 'SENT' && <p className="mt-1 text-sm text-muted-foreground">Text sent to {digitGroups(row.phone)}</p>}
      {waiting && row.text === 'FAILED' && row.sendCount === 0 && <p className="mt-2 text-sm font-medium text-destructive">The text was not sent. Send the link from your own phone.</p>}
      {waiting && row.text === 'ENDED' && <p className="mt-2 text-sm font-medium">The link in the text no longer works. Send it again.</p>}
      {row.problem && <p className="mt-2 text-sm font-medium">{row.problem}</p>}
      {urgent && <p className="mt-2 text-sm font-semibold">Call the customer. The link stops working soon.</p>}

      <div className="mt-3 flex flex-wrap gap-2">
        {row.stage !== 'PAID' && (
          <Button asChild variant={urgent ? 'default' : 'outline'} className="h-11"><a href={`tel:${row.phone}`} aria-label={`Call ${row.callerName}`}><Phone aria-hidden /> Call</a></Button>
        )}
        {waiting && row.stage !== 'PAYING' && (
            <Button type="button" variant={row.stage === 'NOT_SENT' && !urgent ? 'default' : 'outline'} className="h-11" onClick={() => onSend(row)}><Send aria-hidden /> {row.sendCount ? 'Send again' : 'Send link'}</Button>
        )}
        {(waiting || row.canEdit) && row.stage !== 'PAYING' && (
          <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={() => act('extend')}><Clock aria-hidden /> More time</Button>
        )}
        {row.canEdit && <Button type="button" variant="outline" className="h-11" onClick={() => onEdit(row)}><Pencil aria-hidden /> Edit</Button>}
        {row.canCancel && (
          <Button type="button" variant="ghost" className="h-11 text-destructive" disabled={busy} onClick={() => { if (confirm(`Cancel ${row.code}? The payment link stops working.`)) void act('cancel'); }}>
            <X aria-hidden /> Cancel
          </Button>
        )}
      </div>
    </li>
  );
}
