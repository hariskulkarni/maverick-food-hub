/**
 * /admin/onboarding — "Get your restaurant live" guided setup.
 *
 * Server component: loads everything the steps need from the real tables
 * (restaurant, branches + hours + zones, menu stats, team, integration
 * statuses, QR) plus persisted progress and live readiness, then hands one
 * serialisable object to the client wizard. Every step writes through the
 * existing admin APIs; router.refresh() re-runs this loader afterwards.
 */
import Link from 'next/link';
import { requireTenantAdmin } from '@/server/tenancy';
import { onboardingData } from '@/server/onboarding-data';
import { isStepKey } from '@/lib/onboarding/steps';
import { OnboardingWizard } from './wizard-client';
import { novaryqFlagOn } from '@/server/novaryq/config';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Admin · Get your restaurant live' };

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  const restaurant = await requireTenantAdmin();
  const { step } = await searchParams;

  const data = await onboardingData(restaurant);

  return (
    <div className="p-4 sm:p-6 max-w-5xl">
      {novaryqFlagOn() && (
        <Link href="/admin/integrations" className="mb-4 block rounded-xl border bg-card p-4 text-sm transition-colors hover:bg-accent">
          <b>Already on Novaryq India?</b> Connect your POS instead of typing your menu: Flavrly orders go to your Novaryq kitchen,
          and your Novaryq menu, prices and sold-out items stay in sync. <span className="text-primary">Set up POS integration →</span>
        </Link>
      )}
      <OnboardingWizard data={JSON.parse(JSON.stringify(data))} initialStep={isStepKey(step) ? step : data.progress.currentStep} />
    </div>
  );
}
