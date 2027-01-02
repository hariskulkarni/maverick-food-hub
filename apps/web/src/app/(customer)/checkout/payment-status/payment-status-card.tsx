import type { ReactNode } from 'react';
import Link from 'next/link';
import { CheckCircle2, Clock, CreditCard, Loader2, Undo2, XCircle } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { brand } from '@/lib/brand';
import { exactMoney } from '@/lib/checkout-helpers';
import type { Phase, Rail } from './states';
import { TestBadge } from '@/components/test-mode';

export interface PaymentStatusCardProps {
  rail: Rail;
  phase: Phase;
  orderId: string;
  orderCode: string | null;
  amount: number | null;
  /** The order was cancelled or already moved on, so it can no longer be paid. */
  closed: boolean;
  /** Waiting longer than usual. */
  slow: boolean;
  /** Message from the PhonePe / Flavrly PG status endpoint. */
  message: string | null;
  canRetry: boolean;
  busy: boolean;
  onPay: () => void;
  onCheckAgain: () => void;
}

const LOOK: Record<Phase, { icon: typeof Clock; tone: string }> = {
  CONFIRMING: { icon: Loader2, tone: 'bg-primary/10 text-primary' },
  STILL_CONFIRMING: { icon: Clock, tone: 'bg-primary/10 text-primary' },
  PAID: { icon: CheckCircle2, tone: 'bg-success/10 text-success pop-in motion-reduce:animate-none' },
  UNPAID: { icon: CreditCard, tone: 'bg-secondary text-primary' },
  REFUNDING: { icon: Undo2, tone: 'bg-success/10 text-success' },
  REFUND_SENT: { icon: Undo2, tone: 'bg-success/10 text-success' },
  NOT_REFUNDED: { icon: CreditCard, tone: 'bg-secondary text-primary' },
  FAILED: { icon: XCircle, tone: 'bg-destructive/10 text-destructive' },
};

function copyFor(p: PaymentStatusCardProps): { title: string; body: ReactNode; note?: ReactNode } {
  const isYoupi = p.rail === 'youpi';
  switch (p.phase) {
    case 'CONFIRMING':
      if (isYoupi) {
        return {
          title: 'Payment is being confirmed',
          body: p.message ?? 'We are checking your UPI transfer. Your order stays pending until the bank credit is confirmed.',
          note: 'You can return to your order later. If the amount was debited, please do not pay again until the first payment has been checked.',
        };
      }
      if (p.rail === 'phonepe') {
        return {
          title: 'Confirming your payment…',
          body: 'This usually takes a few seconds. If you paid by UPI collect, approve the request in your UPI app.',
          note: 'Please don’t close this page.',
        };
      }
      return p.slow
        ? {
            title: 'Still confirming your payment…',
            body: 'Your bank is taking longer than usual. We keep checking, and your order goes to the restaurant as soon as we hear back.',
            note: 'If money has left your account, please don’t pay again. You can close this page; your order updates by itself.',
          }
        : {
            title: 'Confirming your payment…',
            body: 'We’re checking with Razorpay. This usually takes a few seconds.',
            note: 'Please don’t pay again while we check.',
          };
    case 'STILL_CONFIRMING':
      return {
        title: 'We’re still waiting for your bank',
        body: 'Your order is saved. It goes to the restaurant as soon as the payment is confirmed, and you don’t need to keep this page open.',
        note: 'If money has left your account, please don’t pay again. Contact us and we’ll check it for you.',
      };
    case 'PAID':
      return {
        title: 'Payment received',
        body: `${p.orderCode ? `Order ${p.orderCode}` : 'Your order'} is confirmed. Taking you to tracking…`,
      };
    case 'UNPAID':
      if (p.closed) {
        return {
          title: 'This order is closed',
          body: 'Razorpay has no completed payment for this order and it can’t be paid any more. You’re welcome to place a new one.',
          note: 'Did your bank show a debit? Contact us and we’ll check it for you.',
        };
      }
      return {
        title: 'Your order isn’t paid yet',
        body: 'Razorpay has no completed payment for this order, so the restaurant hasn’t started on it. Your order is saved and you can pay now.',
        note: 'Did your bank show a debit? Wait a few minutes before paying again. This page keeps checking.',
      };
    case 'REFUNDING':
      return {
        title: 'Your refund is on its way',
        body: 'We’re sending your money back. There’s nothing you need to do, and your order page shows where it is going.',
        note: 'How long it takes to reach you depends on your bank or payment provider.',
      };
    case 'REFUND_SENT':
      return {
        title: 'A refund has been sent',
        body: 'Your order page shows how much was sent and where it went.',
        note: 'When it shows up depends on your bank or payment provider.',
      };
    case 'NOT_REFUNDED':
      return {
        title: 'We have your payment, but this order is closed',
        body: 'The order was cancelled or couldn’t be completed. No refund has been sent yet.',
        note: 'Please contact us with your order code and we’ll look into your payment.',
      };
    case 'FAILED':
      return {
        title: isYoupi ? 'Payment not confirmed' : 'Payment didn’t go through',
        body: p.message ?? 'The payment did not go through.',
        note: isYoupi
          ? 'A failed checkout does not prove that no bank debit occurred. If you paid, contact support with your UPI reference (UTR/RRN). Do not pay again until the first transfer has been checked.'
          : 'Please check your bank statement before trying again. If you were debited, contact your payment provider or our support team.',
      };
  }
}

export function PaymentStatusCard(p: PaymentStatusCardProps) {
  const { icon: Icon, tone } = LOOK[p.phase];
  const { title, body, note } = copyFor(p);
  const showPay = (p.phase === 'UNPAID' && !p.closed) || (p.phase === 'FAILED' && (p.rail !== 'youpi' || p.canRetry));
  const settled = p.phase !== 'CONFIRMING';
  const whatsapp = brand.supportWhatsapp?.replace(/\D/g, '');

  return (
    <Card className="overflow-hidden">
      <CardContent className="p-6 text-center sm:p-8">
        {/* One region that stays mounted, so each change of state is announced once. */}
        <div role="status" aria-live="polite" aria-atomic="true">
          <div className={`mx-auto grid size-16 place-items-center rounded-2xl ${tone}`}>
            <Icon aria-hidden className={`size-8 ${p.phase === 'CONFIRMING' ? 'animate-spin motion-reduce:animate-none' : ''}`} />
          </div>
          <h1 className="display mt-5 text-balance text-xl font-semibold sm:text-2xl">{title}</h1>
          <p className="mt-2 text-sm text-muted-foreground break-words">{body}</p>
          {note && <p className="mt-3 rounded-lg bg-muted/60 px-3 py-2 text-xs text-foreground/80 break-words">{note}</p>}
        </div>

        {(p.orderCode || p.amount !== null) && (
          <dl className="mt-5 flex flex-wrap justify-center gap-x-6 gap-y-1 border-t pt-4 text-sm">
            {p.orderCode && (
              <div className="flex gap-1.5">
                <dt className="text-muted-foreground">Order</dt>
                <dd className="font-mono font-medium">{p.orderCode} <TestBadge code={p.orderCode} /></dd>
              </div>
            )}
            {p.amount !== null && (
              <div className="flex gap-1.5">
                <dt className="text-muted-foreground">Order total</dt>
                <dd className="font-medium">{exactMoney(p.amount)}</dd>
              </div>
            )}
          </dl>
        )}

        {(settled || p.slow) && (
          <div className="mt-6 grid gap-2">
            {showPay && (
              <Button size="lg" onClick={p.onPay} disabled={p.busy}>
                {p.busy ? 'Opening payment…' : p.phase === 'FAILED' ? 'Try payment again' : `Pay now${p.amount !== null ? ` · ${exactMoney(p.amount)}` : ''}`}
              </Button>
            )}
            {p.phase === 'STILL_CONFIRMING' && (
              <Button size="lg" onClick={p.onCheckAgain}>
                Check again
              </Button>
            )}
            <Button size="lg" variant="outline" asChild>
              <Link href={`/orders/${p.orderId}`}>View order</Link>
            </Button>
          </div>
        )}

        {p.phase !== 'PAID' && (settled || p.slow) && (
          <p className="mt-4 text-sm text-muted-foreground">
            Need help?{' '}
            <Link href={`/help?order=${encodeURIComponent(p.orderId)}`} className="inline-flex min-h-[44px] items-center font-medium text-primary underline">
              Report a payment problem
            </Link>
            {brand.supportPhone && (
              <>
                {' '}or{' '}
                <a href={`tel:${brand.supportPhone}`} className="inline-flex min-h-[44px] items-center font-medium text-primary underline">
                  call us
                </a>
              </>
            )}
            {whatsapp && (
              <>
                {' '}or{' '}
                <a href={`https://wa.me/${whatsapp}`} className="inline-flex min-h-[44px] items-center font-medium text-primary underline">
                  WhatsApp
                </a>
              </>
            )}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
