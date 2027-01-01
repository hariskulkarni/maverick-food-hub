import { EmailOrForm } from '@/app/(customer)/privacy/email-or-form';
import { brand } from '@/lib/brand';
import { POLICIES_UPDATED } from '@/lib/legal';
import { LegalLanguageNote } from '@/components/legal-language-note';

export const metadata = {
  title: 'Cookie Policy',
  description: `How ${brand.name} uses cookies and similar technologies.`
};

const COOKIE_TYPES = [
  {
    t: 'Strictly necessary',
    d: 'Keep you signed in, remember the contents of your cart, secure your session and let core pages load. The platform cannot work without these, so they cannot be switched off.'
  },
  {
    t: 'Preferences',
    d: 'Remember choices such as your delivery location, your cookie choice and display settings, so you do not have to set them again each visit.'
  }
];

export default function CookiesPage() {
  return (
    <div className="container py-12 md:py-16 max-w-3xl">
      <div className="text-xs font-semibold uppercase tracking-wider text-primary">Legal</div>
      <h1 className="display mt-2 text-3xl md:text-4xl font-semibold">Cookie Policy</h1>
      <p className="mt-2 text-sm text-muted-foreground">Last updated: {POLICIES_UPDATED}</p>
      <LegalLanguageNote />

      <p className="mt-6 text-[15px] leading-relaxed text-foreground/90">
        This Cookie Policy explains how {brand.name} uses cookies and similar technologies when
        you use our website and apps. It should be read alongside our{' '}
        <a href="/privacy" className="text-primary underline">
          Privacy Policy
        </a>
        .
      </p>

      <div className="mt-10 space-y-10 text-[15px] leading-relaxed text-foreground/90">
        <section>
          <h2 className="display text-xl font-semibold">1. What are cookies?</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            Cookies are small text files stored on your device when you visit a website. They
            let the site remember your actions and preferences over time. We also use your
            browser&apos;s local storage, for example for your cart. We call all of these
            &ldquo;cookies&rdquo; in this policy.
          </p>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">2. Types of cookies we use</h2>
          <div className="mt-4 divide-y rounded-2xl border">
            {COOKIE_TYPES.map((c) => (
              <div key={c.t} className="p-4">
                <h3 className="font-semibold">{c.t}</h3>
                <p className="mt-1 text-sm text-muted-foreground leading-relaxed">{c.d}</p>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">3. Third-party cookies</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            Google, Razorpay and MSG91 may set their own cookies when you sign in or pay
            through them. Their own privacy policies apply. We do not use analytics or advertising cookies.
          </p>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">4. Managing your cookies</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            If we ever add optional cookies, we use them only if you chose &ldquo;Accept all&rdquo;.
            To change your choice, or to delete cookies, clear this site&apos;s data in your browser
            settings, and we ask you again. Please note that blocking strictly necessary cookies will stop parts of
            the platform — such as signing in and checking out — from working.
          </p>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">5. Changes to this policy</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            We may update this Cookie Policy as our use of cookies changes. The latest version
            will always be posted here with its &ldquo;last updated&rdquo; date.
          </p>
        </section>

        <section>
          <h2 className="display text-xl font-semibold">6. Contact</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            Questions about our use of cookies?{' '}
            <EmailOrForm verb="Email" email={brand.privacyEmail} topic="privacy" />
            .
          </p>
        </section>
      </div>
    </div>
  );
}
