import Link from 'next/link';
import { brand } from '@/lib/brand';
import { LegalIdentity } from '@/components/legal-identity';
import { Card, CardContent } from '@/components/ui/card';
import { ContactForm } from './contact-form';
import {
  Phone,
  MessageCircle,
  Mail,
  ShoppingBag,
  ChefHat,
  Bike,
  ArrowRight
} from 'lucide-react';

export const metadata = {
  title: 'Contact',
  description: `Get in touch with ${brand.name} — support, complaints and help for customers, restaurants and riders.`
};

export default async function ContactPage({ searchParams }: { searchParams: Promise<{ topic?: string | string[] }> }) {
  const { topic } = await searchParams;
  const waNumber = brand.supportWhatsapp?.replace(/\D/g, '') ?? null;

  return (
    <div className="container py-12 md:py-16 max-w-3xl">
      <div className="text-xs font-semibold uppercase tracking-wider text-primary">Contact</div>
      <h1 className="display mt-2 text-3xl md:text-4xl font-semibold">We&apos;d love to hear from you</h1>
      <p className="mt-3 text-lg text-muted-foreground">
        Whether you&apos;re tracking an order, running a kitchen or riding with us, here&apos;s
        how to reach the right team.
      </p>

      {/* The way that always works, signed in or not: a ticket in /platform/support. */}
      <section id="message" className="mt-8 scroll-mt-20">
        <h2 className="display text-2xl font-semibold">Send us a message</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          You get a ticket number as soon as you send this. Our support team replies by email.
        </p>
        <ContactForm topic={topic} />
      </section>

      {/* Channels: only those that are set up */}
      {(brand.supportPhone || waNumber || brand.supportEmail) && (
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        {brand.supportPhone && (
        <Card>
          <CardContent className="p-5">
            <h3 className="font-semibold flex items-center gap-2">
              <Phone className="size-4" /> Call us
            </h3>
            <a href={`tel:${brand.supportPhone}`} className="mt-2 block text-lg hover:text-primary">
              {brand.supportPhone}
            </a>
            <p className="mt-1 text-xs text-muted-foreground">For urgent help with a live order.</p>
          </CardContent>
        </Card>
        )}
        {waNumber && (
        <Card>
          <CardContent className="p-5">
            <h3 className="font-semibold flex items-center gap-2">
              <MessageCircle className="size-4" /> WhatsApp
            </h3>
            <a href={`https://wa.me/${waNumber}`} className="mt-2 block text-lg hover:text-primary">
              {brand.supportWhatsapp}
            </a>
            <p className="mt-1 text-xs text-muted-foreground">
              For order updates and quick questions.
            </p>
          </CardContent>
        </Card>
        )}
        {brand.supportEmail && (
        <Card>
          <CardContent className="p-5">
            <h3 className="font-semibold flex items-center gap-2">
              <Mail className="size-4" /> Email
            </h3>
            <a href={`mailto:${brand.supportEmail}`} className="mt-2 block text-lg hover:text-primary">
              {brand.supportEmail}
            </a>
            <p className="mt-1 text-xs text-muted-foreground">
              For refunds, billing and anything non-urgent.
            </p>
          </CardContent>
        </Card>
        )}
      </div>
      )}

      {/* Routing block */}
      <section className="mt-12">
        <h2 className="display text-2xl font-semibold">Who are you contacting us as?</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Pick the path that fits — it gets you to the right place faster.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {[
            {
              icon: ShoppingBag,
              t: "I'm a customer",
              d: 'Order issues, refunds, delivery problems or account help.',
              href: '/faq',
              cta: 'Help & FAQ'
            },
            {
              icon: ChefHat,
              t: 'I run a restaurant',
              d: 'Onboarding, menu, payouts or partner support.',
              href: '/signup/restaurant',
              cta: 'Partner with us'
            },
            {
              icon: Bike,
              t: 'I want to ride',
              d: 'Sign-up, shifts, earnings and rider support.',
              href: '/signup/rider',
              cta: 'Become a rider'
            }
          ].map(({ icon: Icon, t, d, href, cta }) => (
            <Card key={t} className="flex flex-col">
              <CardContent className="flex flex-1 flex-col p-5">
                <div className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary">
                  <Icon className="size-5" />
                </div>
                <h3 className="mt-3 font-semibold">{t}</h3>
                <p className="mt-1 flex-1 text-sm text-muted-foreground leading-relaxed">{d}</p>
                <Link
                  href={href}
                  className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary hover:text-primary/80 group"
                >
                  {cta}
                  <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section id="grievance" className="mt-12 scroll-mt-20">
        <h2 className="display text-2xl font-semibold">Complaints</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
          <li>
            Send your complaint with the form above and choose &ldquo;Complaint&rdquo;. For an order,{' '}
            <Link href="/help" className="text-primary underline">report a problem</Link> and add the order code.
          </li>
          <li>
            You see a ticket number and a copy of what you wrote on the screen at once. This confirms that we have your complaint. Keep both.
            An email does not get a ticket number, so please use the form.
          </li>
          <li>A person on our team looks at it and replies. We acknowledge every complaint within 24 hours and resolve it within 7 days.</li>
          <li>Not solved? Send the form again with your ticket number and say that you want a second review.</li>
        </ol>
        <p className="mt-3 text-sm text-muted-foreground">
          You can also call the National Consumer Helpline on 1915.{' '}
          {brand.privacyEmail
            ? <>For privacy, email <a href={`mailto:${brand.privacyEmail}`} className="text-primary underline">{brand.privacyEmail}</a>.</>
            : <>For privacy, use the form above and choose &ldquo;Privacy or my data&rdquo;.</>}
        </p>
        <LegalIdentity className="mt-4" />
      </section>

      <nav aria-label="Policies" className="mt-12 border-t pt-6">
        <ul className="flex flex-wrap gap-x-6 text-sm">
          {[
            ['/refunds', 'Refund & Cancellation'],
            ['/delivery', 'Delivery Policy'],
            ['/pricing', 'Pricing & Charges'],
            ['/partner-terms', 'Partner Terms'],
            ['/terms', 'Terms of Service'],
            ['/privacy', 'Privacy Policy']
          ].map(([href, label]) => (
            <li key={href}>
              <Link href={href} className="inline-flex min-h-[44px] items-center text-primary underline">
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
