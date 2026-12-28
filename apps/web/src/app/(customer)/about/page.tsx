import Link from 'next/link';
import { brand } from '@/lib/brand';
import { LegalIdentity } from '@/components/legal-identity';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ChefHat, Bike, ShoppingBag, ArrowRight } from 'lucide-react';

export const metadata = {
  title: 'About',
  description: `The story behind ${brand.name} — the food marketplace connecting kitchens, customers and riders.`
};

export default function AboutPage() {
  return (
    <div className="container py-12 md:py-16 max-w-3xl">
      <div className="text-xs font-semibold uppercase tracking-wider text-primary">About us</div>
      <h1 className="display mt-2 text-3xl md:text-4xl font-semibold">About {brand.name}</h1>
      <p className="mt-3 text-lg text-muted-foreground">{brand.tagline}</p>

      <div className="mt-8 space-y-4 text-[15px] leading-relaxed text-foreground/90">
        <p>
          {brand.name} is a food marketplace. Restaurants list their menus, customers order from them, and
          riders deliver.
        </p>
        <p>
          Restaurants pay a commission on each order. The rates are public: see{' '}
          <Link href="/pricing" className="text-primary underline">pricing</Link> and the{' '}
          <Link href="/partner-terms" className="text-primary underline">partner terms</Link>.
        </p>
      </div>

      {/* Mission */}
      <section className="mt-12">
        <h2 className="display text-2xl font-semibold">Our mission</h2>
        <p className="mt-3 text-[15px] leading-relaxed text-foreground/90">
          Make it effortless for any kitchen to sell online, give customers an honest, reliable
          way to order from them, and pay riders fairly for the work they do.
        </p>
      </section>

      {/* How it works */}
      <section className="mt-12">
        <h2 className="display text-2xl font-semibold">How it works</h2>
        <ol className="mt-4 space-y-4">
          {[
            {
              n: '1',
              t: 'A kitchen lists its menu',
              d: 'Restaurants apply, we review the application, and they publish their dishes, prices and photos.'
            },
            {
              n: '2',
              t: 'A customer places an order',
              d: 'You browse kitchens near you, build a cart, and pay online or in cash where the restaurant offers it.'
            },
            {
              n: '3',
              t: 'A rider delivers it',
              d: 'A rider picks up the order from the kitchen, and you follow it to your door. You can also choose pickup where the restaurant offers it.'
            }
          ].map(({ n, t, d }) => (
            <li key={n} className="flex gap-4">
              <div className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                {n}
              </div>
              <div>
                <h3 className="font-semibold">{t}</h3>
                <p className="mt-1 text-sm text-muted-foreground leading-relaxed">{d}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* Three sides */}
      <section className="mt-12">
        <h2 className="display text-2xl font-semibold">The three sides of the marketplace</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {[
            {
              icon: ShoppingBag,
              t: 'Customers',
              d: 'Kitchens near you in one place, with every charge shown before you pay.'
            },
            {
              icon: ChefHat,
              t: 'Restaurants',
              d: 'An online menu, orders, payments and delivery in one dashboard.'
            },
            {
              icon: Bike,
              t: 'Riders',
              d: 'Choose when to go online, and see your earnings for each trip.'
            }
          ].map(({ icon: Icon, t, d }) => (
            <Card key={t}>
              <CardContent className="p-5">
                <div className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary">
                  <Icon className="size-5" />
                </div>
                <h3 className="mt-3 font-semibold">{t}</h3>
                <p className="mt-1 text-sm text-muted-foreground leading-relaxed">{d}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {/* Where we are */}
      <section className="mt-12">
        <h2 className="display text-2xl font-semibold">Where we are</h2>
        <p className="mt-3 text-[15px] leading-relaxed text-foreground/90">
          {brand.name} is operated from Andhra Pradesh, India. If your favourite restaurant isn&apos;t
          on the platform yet, tell them about us.
        </p>
        <LegalIdentity />
      </section>

      {/* CTA */}
      <div className="mt-12 flex flex-wrap gap-3">
        <Button asChild className="group">
          <Link href="/signup/restaurant">
            List your restaurant
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </Button>
        <Button variant="outline" asChild>
          <Link href="/careers">Careers</Link>
        </Button>
        <Button variant="ghost" asChild>
          <Link href="/contact">Get in touch</Link>
        </Button>
      </div>
    </div>
  );
}
