import Link from 'next/link';
import { brand } from '@/lib/brand';
import { PARTNER_TERMS_VERSION } from '@/lib/partner-terms';
import {
  commissionBase,
  commissionOn,
  DEFAULT_COMMISSION_PCT,
  DEFAULT_PAYMENT_FEE_PCT,
  DEFAULT_TCS_PCT,
  DEFAULT_TDS_PCT,
  GST_ON_FEE_PCT
} from '@/lib/platform-fees';
import { clampTwo, money } from '@/lib/utils';
import { LegalIdentity } from '@/components/legal-identity';
import { LegalLanguageNote } from '@/components/legal-language-note';

export const metadata = {
  title: 'Partner Terms for Restaurants',
  description: `What a restaurant agrees to on ${brand.name}: commission, fees, payouts, food safety and leaving.`
};

const h2 = 'display text-xl font-semibold';
const list = 'mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground';

/** Worked example, calculated with the same rates and formula as the settlement. */
function example() {
  const food = 500;
  const discount = 50;
  const base = commissionBase(food, discount);
  const commission = commissionOn(base, DEFAULT_COMMISSION_PCT);
  return { food, discount, base, commission, gst: clampTwo((commission * GST_ON_FEE_PCT) / 100) };
}

export default function PartnerTermsPage() {
  const ex = example();
  const rupees = (n: number) => money(n, { decimal: true });
  return (
    <div className="container py-12 md:py-16 max-w-3xl">
      <div className="text-xs font-semibold uppercase tracking-wider text-primary">For restaurants</div>
      <h1 className="display mt-2 text-3xl md:text-4xl font-semibold">Partner Terms for Restaurants</h1>
      <p className="mt-2 text-sm text-muted-foreground">Version: {PARTNER_TERMS_VERSION}</p>

      <p className="mt-6 text-[15px] leading-relaxed text-foreground/90">
        These terms apply when you sell food through {brand.name}. You accept this version when you sign up. The{' '}
        <Link href="/terms" className="text-primary underline">Terms of Service</Link> also apply.
      </p>
      <LegalIdentity />
      <LegalLanguageNote />

      <div className="mt-10 space-y-10 text-[15px] leading-relaxed text-foreground/90">
        <section>
          <h2 className={h2}>1. What we charge</h2>
          <div className="mt-3 overflow-x-auto rounded-2xl border">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted/40">
                <tr>
                  <th scope="col" className="p-3 font-semibold">Charge</th>
                  <th scope="col" className="p-3 font-semibold">Rate</th>
                  <th scope="col" className="p-3 font-semibold">Charged on</th>
                </tr>
              </thead>
              <tbody className="divide-y text-muted-foreground">
                <tr>
                  <td className="p-3 text-foreground">Commission</td>
                  <td className="p-3">{DEFAULT_COMMISSION_PCT}%</td>
                  <td className="p-3">Food value of each delivered order, after the discounts you pay for. Not on GST, packaging or the delivery fee.</td>
                </tr>
                <tr>
                  <td className="p-3 text-foreground">Online payment fee</td>
                  <td className="p-3">{DEFAULT_PAYMENT_FEE_PCT}%, or the payment gateway&apos;s actual fee where it reports one</td>
                  <td className="p-3">Only money collected online through {brand.name}&apos;s payment account. Not on cash, and not on payments that go straight to your own account.</td>
                </tr>
                <tr>
                  <td className="p-3 text-foreground">GST on our charges</td>
                  <td className="p-3">{GST_ON_FEE_PCT}%</td>
                  <td className="p-3">The commission and the online payment fee.</td>
                </tr>
              </tbody>
            </table>
          </div>
          <ul className={list}>
            <li>There is no setup cost and no monthly fee.</li>
            <li>These are our standard rates. If we agree different rates with you, your dashboard shows the rates used for your orders.</li>
            <li>A cancelled order has no commission. If part of an order is refunded, the commission is reduced in the same proportion.</li>
          </ul>
        </section>

        <section>
          <h2 className={h2}>2. Example</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            A customer orders food worth {rupees(ex.food)} and uses a {rupees(ex.discount)} discount that you pay for.
          </p>
          <ul className={list}>
            <li>Food value after your discount: {rupees(ex.base)}</li>
            <li>Commission at {DEFAULT_COMMISSION_PCT}%: {rupees(ex.commission)}</li>
            <li>GST on the commission at {GST_ON_FEE_PCT}%: {rupees(ex.gst)}</li>
            <li>Commission and GST together: {rupees(clampTwo(ex.commission + ex.gst))}</li>
          </ul>
          <p className="mt-3 text-sm text-muted-foreground">
            The online payment fee and the taxes in section 3 are separate, and apply only as described there.
          </p>
        </section>

        <section>
          <h2 className={h2}>3. Taxes we deduct</h2>
          <ul className={list}>
            <li>
              Income-tax TDS: {DEFAULT_TDS_PCT}% of the order value before discounts and GST, unless the law sets another rate.
            </li>
            <li>
              GST TCS: {DEFAULT_TCS_PCT === 0 ? 'none at present' : `${DEFAULT_TCS_PCT}%`}. If the law requires it, we deduct it at the legal rate.
            </li>
            <li>Your settlement report shows each deduction. Check your own tax position with your accountant.</li>
          </ul>
        </section>

        <section>
          <h2 className={h2}>4. How you are paid</h2>
          <ul className={list}>
            <li>For money that {brand.name} collects, you receive the order value minus the charges and taxes above. Discounts that we fund are added back.</li>
            <li>For money that you collect, such as cash at your counter or payments to your own account, you owe us the charges on those orders. We set them off against what we owe you.</li>
            <li>We hold back the amount for an order while cash from the rider is not yet handed over, or while we check who received the payment.</li>
            <li>Your dashboard shows every order, each deduction and the result. Tell us about a mistake through the <Link href="/contact" className="text-primary underline">contact page</Link>.</li>
          </ul>
        </section>

        <section>
          <h2 className={h2}>5. What you must do</h2>
          <ul className={list}>
            <li>Hold a valid FSSAI licence or registration for each kitchen, give us its number and expiry date, and renew it on time.</li>
            <li>Prepare food safely, and follow the food, tax and labour laws that apply to you.</li>
            <li>Keep your menu, prices, veg and non-veg marks, allergen details, photos and opening hours correct.</li>
            <li>Accept or decline each order promptly. An order that nobody accepts in time is cancelled automatically, and any online payment is refunded.</li>
            <li>Pause orders when you cannot cook.</li>
            <li>Use customer details only to complete the order. Do not use them for marketing, and do not share them.</li>
          </ul>
        </section>

        <section>
          <h2 className={h2}>6. Cancellations, refunds and complaints</h2>
          <ul className={list}>
            <li>If you cancel a paid order, the customer gets the full amount back. See the <Link href="/refunds" className="text-primary underline">refund policy</Link>.</li>
            <li>If food is missing, wrong or unsafe, we look at the case with you. The refund given to the customer reduces what you receive for that order.</li>
            <li>Help us answer customer complaints when we ask.</li>
          </ul>
        </section>

        <section>
          <h2 className={h2}>7. Your content</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            Your name, logo, menu and photos stay yours. You let us show them on {brand.name} while you are listed. Only upload content that you have the right to use.
          </p>
        </section>

        <section>
          <h2 className={h2}>8. Pausing and leaving</h2>
          <ul className={list}>
            <li>You can stop at any time. Tell us through the contact page, finish the orders you have accepted, and we settle what is owed on both sides.</li>
            <li>We can pause or remove a restaurant that has no valid FSSAI licence, puts customers at risk, commits fraud or breaks these terms. We tell you the reason.</li>
          </ul>
        </section>

        <section>
          <h2 className={h2}>9. Changes</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            Each version of these terms has a date. If we change a rate or a rule, we publish a new version and tell you before it applies to your orders.
          </p>
        </section>

        <section>
          <h2 className={h2}>10. Law and questions</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            {brand.supportEmail ? (
              <>The laws of India apply. Questions? Email <a href={`mailto:${brand.supportEmail}`} className="text-primary underline">{brand.supportEmail}</a> or use the <Link href="/contact" className="text-primary underline">contact page</Link>.</>
            ) : (
              <>The laws of India apply. Questions? Use the <Link href="/contact" className="text-primary underline">contact page</Link>.</>
            )}
          </p>
        </section>
      </div>
    </div>
  );
}
