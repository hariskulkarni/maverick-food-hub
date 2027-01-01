import { EmailOrForm } from '@/app/(customer)/privacy/email-or-form';
import { brand } from '@/lib/brand';
import { POLICIES_UPDATED } from '@/lib/legal';
import { LegalIdentity } from '@/components/legal-identity';
import { BUG_RETENTION_DAYS as BUG_DAYS } from '@/lib/bug-report';
import { RIDER_INSIGHTS_RETENTION_DAYS as RIDER_DAYS } from '@/server/rider-insights/retention';
import { LegalLanguageNote } from '@/components/legal-language-note';

export const metadata = {
  title: 'Privacy Policy',
  description: `How ${brand.name} collects, uses and protects your personal data.`
};

/** Outside companies the code sends personal data to. Add a line when a new one is connected. */
const PROCESSORS = [
  { name: 'MSG91', use: 'Sends and checks one-time passwords: your phone number.' },
  { name: 'Razorpay', use: 'Take online payments and send refunds, where a restaurant offers them: payment details, amount, and your contact details.' },
  { name: 'Google', use: 'Signs you in if you choose Google: name, email and photo. Also provides restaurant reviews and place search.' },
  { name: 'OpenFreeMap, OpenStreetMap and Photon (komoot)', use: 'Maps and address search: the address you search for, or the map area you look at, and your internet address.' },
  { name: 'Meta (WhatsApp), SMS and email providers', use: 'Send order and account messages when these channels are switched on: your phone number or email, and the message.' },
  { name: 'Exotel', use: 'Connects calls between rider and customer without showing either number, when switched on: both phone numbers.' },
  { name: 'Browser and app push services (such as Google, Apple, Mozilla and Expo)', use: 'Deliver notifications that you allow: a device token and the message.' },
  { name: 'Surepass or Karza', use: 'Check rider documents, when switched on: document numbers and names.' },
  { name: 'AI text providers (Anthropic, OpenAI or NVIDIA)', use: 'Help a restaurant draft replies to its Google reviews, when the restaurant switches it on: the review text. Anthropic also helps our team fix the bugs you report: the report and its picture, without the contact details you typed.' },
  { name: 'Novaryq', use: 'The till system of some restaurants: the order and the details needed to prepare it.' },
  { name: 'Hostinger and Cloudflare', use: 'Run our server and protect the website: all data passes through or is stored on their systems.' }
];

export default function PrivacyPage() {
  return (
    <div className="container py-12 md:py-16 max-w-3xl">
      <div className="text-xs font-semibold uppercase tracking-wider text-primary">Legal</div>
      <h1 className="display mt-2 text-3xl md:text-4xl font-semibold">Privacy Policy</h1>
      <p className="mt-2 text-sm text-muted-foreground">Last updated: {POLICIES_UPDATED}</p>
      <LegalLanguageNote />

      <p className="mt-6 text-[15px] leading-relaxed text-foreground/90">
        This Privacy Policy explains how {brand.name} (&ldquo;we&rdquo;, &ldquo;us&rdquo;) collects,
        uses, shares and protects your personal data when you use our website, apps and
        services. We are committed to handling your data responsibly and in line with India&apos;s
        Digital Personal Data Protection Act, 2023 (DPDP Act), the Digital Personal Data Protection
        Rules, 2025 (DPDP Rules) and other applicable law. By using
        the platform, you agree to the practices described here.
      </p>
      <LegalIdentity className="mt-4" />

      <div className="mt-10 space-y-10 text-[15px] leading-relaxed text-foreground/90">
        <section>
          <h2 className="display text-xl font-semibold">1. Data we collect</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            <li>
              <span className="font-medium text-foreground">Account data</span> — your name,
              mobile number and email address, used to sign you in with a one-time password (OTP)
              or your Google account and, where applicable, a password (stored hashed).
            </li>
            <li>
              <span className="font-medium text-foreground">Order data</span> — the items you
              order, delivery addresses, order notes, and order history.
            </li>
            <li>
              <span className="font-medium text-foreground">Location data</span> — your delivery
              address and, where you allow it, your device location, so riders can find you and
              you can track your order on a live map.
            </li>
            <li>
              <span className="font-medium text-foreground">Payment data</span> — the payment
              status and reference for each order, and the UPI transaction reference (UTR) if you
              choose to enter it. For direct UPI payments, the bank&apos;s credit alert may show the
              payer&apos;s UPI ID or name; we store these in masked form. If you pay through
              Razorpay, it processes the payment and we receive a transaction reference and
              status, not your full card details.
            </li>
            <li>
              <span className="font-medium text-foreground">Device &amp; usage data</span> — IP
              address, device and browser type, and how you interact with the platform, used for
              security and to improve the service.
            </li>
            <li>
              <span className="font-medium text-foreground">Communications</span> — messages you
              send to support, ratings and reviews you leave.
            </li>
            <li>
              <span className="font-medium text-foreground">Bug reports</span> — when you send one with
              &ldquo;Report a bug&rdquo;: your words, the contact details you choose to add, a picture of your
              screen (you see it first and can remove it), the page, your device and browser, and recent errors.
              Passwords, codes and card fields are covered in the picture. We delete reports after {BUG_DAYS} days.
            </li>
            <li>
              <span className="font-medium text-foreground">Rider data</span> — if you apply to ride with
              us: your identity, driving licence and vehicle documents, bank details for payouts, a photo,
              and your trips and earnings. Section 4 explains this.
            </li>
            <li>
              <span className="font-medium text-foreground">Restaurant data</span> — if you list a
              restaurant: contact, licence, tax and bank details.
            </li>
          </ul>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">2. How we use your data</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            <li>To create and manage your account and authenticate you.</li>
            <li>To process orders, route them to restaurants, and dispatch riders.</li>
            <li>To enable live order tracking and accurate delivery estimates.</li>
            <li>To process payments, refunds and payouts.</li>
            <li>
              To confirm and reconcile UPI payments by matching the bank&apos;s credit alert to your
              order (see section 5).
            </li>
            <li>To provide customer support and respond to your requests.</li>
            <li>To send service messages about your orders and account.</li>
            <li>
              To send promotional messages where you have opted in — you can opt out at any
              time.
            </li>
            <li>To detect, prevent and investigate fraud, abuse and security incidents.</li>
            <li>To comply with our legal and tax obligations.</li>
          </ul>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">3. Location data for delivery</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            Location data is central to a delivery service. We use your saved delivery address
            to route orders, and — only with your permission — your live device location to
            place you accurately on the map. Riders see
            only the information needed to complete your delivery. You can withdraw location
            permission in your device settings at any time, though some features (such as
            live tracking) may not work without it.
          </p>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">4. Riders: documents and location</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            <li>
              We use your documents to check who you are and that you may drive. Document numbers are
              encrypted, and the files are private: only you and the staff who review riders can open them.
            </li>
            <li>
              While you are online or delivering, the rider app sends your location so that we can offer you
              nearby orders and show the customer where their order is. The customer sees your location only
              while you are delivering their order.
            </li>
            <li>
              We also record battery, network and app details, and signs of a faked location, to keep deliveries
              reliable and to prevent fraud.
            </li>
            <li>
              If you press the SOS button, your location and details go to our team so that they can help you.
            </li>
          </ul>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">5. UPI payments and how we confirm them</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            <li>
              When you pay by UPI, the money goes directly from your UPI app to the UPI ID of{' '}
              {brand.name} or the restaurant shown at checkout, by QR code or by opening your UPI
              app.
            </li>
            <li>
              Our self-hosted payment software (&ldquo;{brand.name} PG&rdquo;) confirms the payment
              by matching the bank&apos;s credit alert, received on the merchant&apos;s own phone or
              bank-alert mailbox, to your order using the amount, the bank reference (UTR) and the
              time.
            </li>
            <li>
              {brand.name} PG does not access your phone, your SMS or any of your other
              messages.
            </li>
            <li>
              Payments flagged by our risk checks may be held for review before the order is
              confirmed. Screenshots are not accepted as proof of payment.
            </li>
            <li>
              We never ask for your UPI PIN and never send UPI &ldquo;collect&rdquo; requests to
              receive payment. Never share your UPI PIN or OTP with anyone.
            </li>
          </ul>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">6. How we share data</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            We do not sell your personal data. We share it only as needed to run the service:
          </p>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            <li>
              <span className="font-medium text-foreground">Restaurants</span> — receive your
              order details and the name and contact needed to prepare and confirm it.
            </li>
            <li>
              <span className="font-medium text-foreground">Riders</span> — receive your
              delivery address, contact number and live location during an active delivery.
            </li>
            <li>
              <span className="font-medium text-foreground">Companies that provide our services</span> — listed below.
              Each receives only what its service needs.
            </li>
            <li>
              <span className="font-medium text-foreground">Banks</span> — UPI payments move
              between your bank and the payee&apos;s bank over the UPI network; for refunds and
              disputes we share the transaction reference with the banks involved.
            </li>
            <li>
              <span className="font-medium text-foreground">Legal authorities</span> — where
              required by law, court order or to protect rights and safety.
            </li>
          </ul>
          <h3 className="mt-6 font-semibold">Companies we use</h3>
          <div className="mt-3 divide-y rounded-2xl border text-sm">
            {PROCESSORS.map((p) => (
              <div key={p.name} className="p-4">
                <p className="font-medium">{p.name}</p>
                <p className="mt-1 text-muted-foreground">{p.use}</p>
              </div>
            ))}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            Some of these companies may process data outside India.
          </p>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">7. Data retention</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            We keep your personal data only as long as needed for the purposes above.
          </p>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            <li>
              Bank alert text used to confirm UPI payments is redacted and kept for 30 days.
            </li>
            <li>
              Order and matched payment records are kept as required by law (for example, tax and
              accounting rules) and to resolve disputes.
            </li>
            <li>Payment records that could not be matched to an order are kept for 90 days.</li>
            <li>Payment messages from our own UPI software have their details removed after {process.env.PG_WEBHOOK_PAYLOAD_RETENTION_DAYS ?? 90} days.</li>
            <li>
              Rider location points and online status history are deleted after {RIDER_DAYS.breadcrumbs} days, and
              device readings after {RIDER_DAYS.deviceSamples} days. A summary of each trip, without the location
              points, is kept.
            </li>
            <li>
              Rider documents are kept while the rider works with us and as long as the law or a dispute requires.
            </li>
            <li>
              Account data is kept while your account is active. Backups can hold deleted data until they are
              replaced by newer ones.
            </li>
          </ul>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">8. Deleting your account</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            <li>
              Customers can delete their account in{' '}
              <a href="/profile/security" className="text-primary underline">
                Profile, Security
              </a>
              . It takes effect at once, unless you have an order in progress.
            </li>
            <li>
              We remove your name, email, phone number, photo, password and saved addresses, and sign you out
              everywhere. Past orders stay for tax and accounting, but no longer show your name or contact details.
            </li>
            <li>
              If you have ordered or received an offer, we keep a scrambled fingerprint of your phone number, not the
              number itself, so that first-order offers and sign-up rewards cannot be claimed again with the same phone.
            </li>
            <li>
              Riders can ask us to delete their account and documents from the Profile page of the rider app.
              Restaurant staff: contact support.
            </li>
          </ul>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">9. Your rights</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            Under the DPDP Act and DPDP Rules you have the right to:
          </p>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            <li>Access a summary of the personal data we hold about you.</li>
            <li>Request correction of inaccurate or incomplete data.</li>
            <li>Request erasure of your data where it is no longer needed.</li>
            <li>Withdraw consent you have previously given.</li>
            <li>Nominate another person to exercise your rights in the event of incapacity.</li>
            <li>Raise a grievance with us, and escalate to the Data Protection Board of India.</li>
          </ul>
          <p className="mt-3 text-sm text-muted-foreground">
            To use any of these rights, contact us using the details below. We will respond
            within the time the DPDP Act and DPDP Rules require. If you are not satisfied with our response, you may escalate your complaint to
            the Data Protection Board of India.
          </p>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">10. Data security</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            We use encryption in transit, hashed passwords, access controls and monitoring to
            protect your data. No system is perfectly secure, but we work to limit risk and will
            notify you and the relevant authority of any breach as required by law.
          </p>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">11. Cookies</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            We use cookies and similar storage to keep you signed in, and to remember your cart and
            your choices. For details, see our{' '}
            <a href="/cookies" className="text-primary underline">
              Cookie Policy
            </a>
            .
          </p>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">12. Children</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            The platform is not intended for anyone under 18. We do not knowingly collect data
            from children. If you believe a child has provided us data, contact us and we will
            remove it.
          </p>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">13. Changes to this policy</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            We may update this policy from time to time. We will post the revised version here
            with a new &ldquo;last updated&rdquo; date, and notify you of material changes.
          </p>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">14. Contact and complaints</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            For any privacy question or to exercise your rights,{' '}
            <EmailOrForm email={brand.privacyEmail} topic="privacy" />
            {brand.supportPhone ? <> or call {brand.supportPhone}.</> : '.'}{' '}
            {brand.privacyEmail ? (
              <>
                To get a ticket number, use the form on our{' '}
                <a href="/contact#grievance" className="text-primary underline">
                  contact page
                </a>
                .
              </>
            ) : 'You get a ticket number at once.'}
          </p>
        </section>
      </div>
    </div>
  );
}
