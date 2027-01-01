import { EmailOrForm } from '@/app/(customer)/privacy/email-or-form';
import Link from 'next/link';
import { brand } from '@/lib/brand';
import { POLICIES_UPDATED } from '@/lib/legal';
import { DEFAULT_COMMISSION_PCT, DEFAULT_PAYMENT_FEE_PCT, GST_ON_FEE_PCT } from '@/lib/platform-fees';
import { LegalLanguageNote } from '@/components/legal-language-note';

export const metadata = {
  title: 'Pricing & Charges',
  description: `What makes up the total you pay for an order on ${brand.name}.`
};

export default function PricingPage() {
  return (
    <div className="container py-12 md:py-16 max-w-3xl">
      <div className="text-xs font-semibold uppercase tracking-wider text-primary">Legal</div>
      <h1 className="display mt-2 text-3xl md:text-4xl font-semibold">Pricing &amp; Charges</h1>
      <p className="mt-2 text-sm text-muted-foreground">Last updated: {POLICIES_UPDATED}</p>
      <LegalLanguageNote />

      <p className="mt-6 text-[15px] leading-relaxed text-foreground/90">
        The order summary at checkout lists every charge before you pay, and the same breakdown stays on
        your order page. All prices are in Indian rupees. This page explains each line.
      </p>

      <div className="mt-10 space-y-10 text-[15px] leading-relaxed text-foreground/90">
        <section>
          <h2 className="display text-xl font-semibold">1. What makes up your total</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            <li>
              <span className="font-medium text-foreground">Item prices</span> — set by each restaurant and shown on its menu. Sizes and add-ons can change the price.
            </li>
            <li>
              <span className="font-medium text-foreground">Tax</span> — worked out on your order and shown as its own line.
            </li>
            <li>
              <span className="font-medium text-foreground">Restaurant packaging</span> — charged by some restaurants. It appears only when it applies.
            </li>
            <li>
              <span className="font-medium text-foreground">Delivery fee</span> — depends on the restaurant and your address. Pickup orders have none.
            </li>
            <li>
              <span className="font-medium text-foreground">Discounts, wallet and loyalty points</span> — taken off the total and shown as separate lines.
            </li>
          </ul>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">2. When prices change</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            <li>
              Restaurants can change menu prices and availability at any time. The price for your order is the one shown at checkout when you place it.
            </li>
            <li>
              Some areas have a minimum order value, shown at checkout.
            </li>
          </ul>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">3. How you can pay</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            <li>
              <span className="font-medium text-foreground">Online</span> — through the restaurant&apos;s payment partner, Razorpay, where the restaurant offers it. The methods you see, such as UPI, cards or netbanking, depend on that partner.
            </li>
            <li>
              <span className="font-medium text-foreground">Direct UPI</span> — offered at some restaurants.
            </li>
            <li>
              <span className="font-medium text-foreground">Cash</span> — to the rider on delivery. Pickup orders are paid online.
            </li>
            <li>
              We never ask for your UPI PIN or OTP. Never share them with anyone.
            </li>
          </ul>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">4. Refunds</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            <li>
              Refunds are based on the amount you actually paid. See our{' '}<a href="/refunds" className="text-primary underline">Refund &amp; Cancellation Policy</a>.
            </li>
          </ul>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">5. Restaurants and riders</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            <li>
              Restaurants pay a commission of {DEFAULT_COMMISSION_PCT}% on the food value of delivered orders, a fee of{' '}
              {DEFAULT_PAYMENT_FEE_PCT}% on online payments that {brand.name} collects for them, and {GST_ON_FEE_PCT}% GST on both. These are
              the standard rates. There is no setup cost and no monthly fee.
            </li>
            <li>
              The{' '}<Link href="/partner-terms" className="text-primary underline">partner terms</Link>{' '}list every deduction, with an example.
            </li>
          </ul>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">6. Questions</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            <EmailOrForm verb="Email" email={brand.supportEmail} />
            {brand.supportPhone ? <> or call {brand.supportPhone}.</> : '.'}
            {brand.supportEmail && (
              <>
                {' '}You can also use the{' '}
                <a href="/contact" className="text-primary underline">
                  contact page
                </a>
                .
              </>
            )}
          </p>
        </section>
      </div>
    </div>
  );
}
