import { prisma } from '@/server/db';
import { RiderSignupForm } from './form';
import { brand } from '@/lib/brand';
import { requestLocale } from '@/i18n/request-locale';
import { RIDER_AGREEMENT, RIDER_AGREEMENT_APPROVED } from '@/lib/rider-consent';
import { AgreementSections } from '@/app/rider/_components/agreement-sections';

export const metadata = { title: 'Become a rider' };

export default async function RiderSignupPage() {
  // Restaurants are an OPTIONAL hint ("I'd like to ride for them") — riders are platform-pool now.
  const restaurants = await prisma.restaurant.findMany({
    where: { status: 'ACTIVE' },
    select: { id: true, name: true, cuisine: true }
  });
  const language = await requestLocale();
  const text = RIDER_AGREEMENT.text[language];
  return (
    <div className="container py-12 max-w-xl">
      <div className="text-xs font-semibold uppercase tracking-wider text-primary">For riders</div>
      <h1 className="display text-3xl font-semibold mb-2">Earn on {brand.name}</h1>
      <p className="text-sm text-muted-foreground mb-6">
        Once approved by the {brand.name} team, you'll see every restaurant's READY orders in a single pool —
        pick whichever fits your route. Peak-hour and rain-day bonuses may be added on top.
      </p>
      <RiderSignupForm
        restaurants={JSON.parse(JSON.stringify(restaurants))}
        agreement={RIDER_AGREEMENT_APPROVED ? { version: RIDER_AGREEMENT.version, language, accept: text.accept } : null}
      >
        <h2 id="agreement-title" className="font-semibold">{text.title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{text.intro}</p>
        <div tabIndex={0} role="region" aria-labelledby="agreement-title" className="mt-3 max-h-80 space-y-3 overflow-y-auto rounded-2xl border bg-muted/30 p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <AgreementSections sections={text.sections} />
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Version {RIDER_AGREEMENT.version}</p>
      </RiderSignupForm>
    </div>
  );
}
