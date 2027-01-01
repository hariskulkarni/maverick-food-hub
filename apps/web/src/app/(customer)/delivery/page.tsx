import { EmailOrForm } from '@/app/(customer)/privacy/email-or-form';
import { brand } from '@/lib/brand';
import { LegalLanguageNote } from '@/components/legal-language-note';

export const metadata = {
  title: 'Delivery Policy',
  description: `How delivery and pickup work on ${brand.name}: areas, fees, timing and handover.`
};

const UPDATED = '28 December 2026';

export default function DeliveryPolicyPage() {
  return (
    <div className="container py-12 md:py-16 max-w-3xl">
      <div className="text-xs font-semibold uppercase tracking-wider text-primary">Legal</div>
      <h1 className="display mt-2 text-3xl md:text-4xl font-semibold">Delivery Policy</h1>
      <p className="mt-2 text-sm text-muted-foreground">Last updated: {UPDATED}</p>
      <LegalLanguageNote />

      <p className="mt-6 text-[15px] leading-relaxed text-foreground/90">
        {brand.name} delivers freshly prepared food from the restaurants listed here. This page explains where
        we deliver, what it costs, how long it takes and what happens at your door.
      </p>

      <div className="mt-10 space-y-10 text-[15px] leading-relaxed text-foreground/90">
        <section>
          <h2 className="display text-xl font-semibold">1. Where we deliver</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            <li>
              Each restaurant delivers to its own area. Choose your address at checkout to see whether that restaurant delivers to you.
            </li>
            <li>
              If your address is outside the area, checkout tells you and you can&apos;t place a delivery order to it. You can still choose pickup where the restaurant offers it.
            </li>
          </ul>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">2. Delivery fee and minimum order</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            <li>
              The delivery fee is worked out for your address and shown in the order summary before you pay.
            </li>
            <li>
              Some areas have a minimum order value. Checkout shows it if your cart is below it.
            </li>
            <li>
              Pickup orders have no delivery fee.
            </li>
          </ul>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">3. How long it takes</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            <li>
              The restaurant starts on your order after it accepts it. An order you pay for online reaches the restaurant once the payment is confirmed.
            </li>
            <li>
              Your order page shows an estimated time and updates as the order moves. It is an estimate, not a guarantee: kitchen load, distance, traffic and weather all affect it.
            </li>
            <li>
              Where a restaurant offers scheduled orders, you can pick a later date and time at checkout.
            </li>
          </ul>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">4. Handover</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            <li>
              <span className="font-medium text-foreground">Delivery</span> — your order page shows a delivery code. Give it to the rider only when you have your food.
            </li>
            <li>
              <span className="font-medium text-foreground">Pickup</span> — show your pickup code at the counter when the order is ready.
            </li>
            <li>
              Please give a correct address and stay reachable on the phone number in your account.
            </li>
          </ul>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">5. If delivery goes wrong</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            <li>
              If the rider can&apos;t reach you or deliver after reasonable attempts, the order may be marked as not delivered.
            </li>
            <li>
              If your order never arrived, or items were missing, wrong or damaged,{' '}<a href="/help" className="text-primary underline">report a problem</a>{' '}with your order code.
            </li>
            <li>
              Refunds are covered by our{' '}<a href="/refunds" className="text-primary underline">Refund &amp; Cancellation Policy</a>. A refund may not apply if the address was wrong or you were unreachable.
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
