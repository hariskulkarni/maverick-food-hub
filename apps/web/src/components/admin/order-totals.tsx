import { Fragment } from 'react';
import { money } from '@/lib/utils';

/** Every price line of an order, so that the lines add up to the total. */
export function OrderTotals({ order: o }: { order: any }) {
  const line = (label: string, value: unknown, off = false) => ({ label, value: Number(value ?? 0), off });
  const lines = [
    line('Subtotal', o.subtotal),
    line('Discount', o.discountAmount, true),
    line('Signup bonus', o.signupBonusApplied, true),
    line('Loyalty', o.loyaltyApplied, true),
    line('Table deposit', o.reservationDepositApplied, true),
    line('Tax', o.taxAmount),
    line('Packing', o.packagingFee),
    line('Delivery', o.deliveryFee),
    line('Wallet', o.walletApplied, true),
  ].filter((l) => l.value > 0 || l.label === 'Subtotal');
  return (
    <div className="p-4 grid grid-cols-2 gap-y-1.5 text-sm">
      {lines.map((l) => (
        <Fragment key={l.label}>
          <span className="text-muted-foreground">{l.label}</span>
          <span className={`text-right tabular-nums ${l.off ? 'text-success' : ''}`}>{l.off && '−'}{money(l.value, { decimal: true })}</span>
        </Fragment>
      ))}
      <span className="border-t mt-2 pt-2 font-semibold">Total</span>
      <span className="border-t mt-2 pt-2 text-right tabular-nums font-bold text-primary">{money(o.total, { decimal: true })}</span>
    </div>
  );
}
