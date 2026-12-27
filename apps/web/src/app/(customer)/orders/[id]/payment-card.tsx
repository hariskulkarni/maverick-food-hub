import Link from 'next/link';
import { Undo2, Wallet } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { brand } from '@/lib/brand';
import { orderPaymentState, type OrderPaymentState } from '@/lib/checkout-helpers';
import { fmtDate, money } from '@/lib/utils';

export interface RefundView {
  id: string;
  amount: number;
  destination: 'WALLET' | 'ORIGINAL_PAYMENT';
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  createdAt: string;
  bankRef: string | null;
}

const STATE: Record<OrderPaymentState, { text: string; tone: string }> = {
  PAID: { text: 'Paid online', tone: 'bg-success/10 text-success' },
  CONFIRMING: { text: 'Waiting for confirmation', tone: 'bg-warning/15 text-foreground' },
  UNPAID: { text: 'Not paid', tone: 'bg-muted text-foreground' },
  REFUNDED: { text: 'Refunded', tone: 'bg-success/10 text-success' },
  CASH: { text: 'Cash', tone: 'bg-muted text-foreground' },
  WALLET: { text: 'Covered by wallet and rewards', tone: 'bg-success/10 text-success' },
};

function refundProgress(r: RefundView): { title: string; detail: string } {
  const wallet = r.destination === 'WALLET';
  if (r.status === 'FAILED') {
    return { title: 'Refund needs attention', detail: 'This refund didn’t go through. Please contact support with your order number.' };
  }
  if (r.status === 'PENDING') {
    return {
      title: 'Refund on its way',
      detail: wallet ? `Going to your ${brand.name} wallet.` : 'Going back to the method you paid with. We’re waiting for the payment provider to confirm it.',
    };
  }
  return wallet
    ? { title: 'Refund complete', detail: `Added to your ${brand.name} wallet.` }
    : { title: 'Refund sent', detail: 'Sent to the method you paid with. When it shows up depends on your bank or payment provider.' };
}

/** What was paid for this order and what is coming back. */
export function PaymentCard({ order, refunds }: { order: any; refunds: RefundView[] }) {
  const state = orderPaymentState(order);
  const cancelled = String(order.status).startsWith('CANCELLED');
  return (
    <Card className="card-lift">
      <CardContent className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold flex items-center gap-2"><Wallet aria-hidden className="size-4 text-primary" /> Payment</h3>
          <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${STATE[state].tone}`}>{STATE[state].text}</span>
        </div>

        {refunds.length > 0 && (
          <ul className="mt-4 space-y-3 border-t pt-4" aria-live="polite">
            {refunds.map((r) => {
              const { title, detail } = refundProgress(r);
              return (
                <li key={r.id} className="flex items-start gap-3 text-sm">
                  <Undo2 aria-hidden className={`mt-0.5 size-4 shrink-0 ${r.status === 'FAILED' ? 'text-destructive' : 'text-success'}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex justify-between gap-3 font-medium"><span>{title}</span><span>{money(r.amount)}</span></div>
                    <p className="text-muted-foreground">{detail}</p>
                    <p className="text-xs text-muted-foreground break-all">
                      {fmtDate(r.createdAt)}
                      {r.bankRef && <> · Bank reference <span className="font-mono text-foreground">{r.bankRef}</span></>}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {cancelled && state === 'PAID' && refunds.length === 0 && (
          <p className="mt-3 text-sm text-muted-foreground">Any refund for this order will show here with its progress.</p>
        )}
        {(refunds.length > 0 || cancelled) && (
          <p className="mt-2 text-sm">
            <Link href={`/help?order=${encodeURIComponent(order.id)}`} className="inline-flex min-h-[44px] items-center font-medium text-primary underline">
              Ask about {refunds.length > 0 ? 'this refund' : 'this payment'}
            </Link>
          </p>
        )}
      </CardContent>
    </Card>
  );
}
