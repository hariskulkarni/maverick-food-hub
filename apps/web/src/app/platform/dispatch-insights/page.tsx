/**
 * /platform/dispatch-insights — super-admin dispatch KPIs, zone supply/demand
 * heat table and the JIT rider-invitation setting. Data comes from
 * /api/platform/dispatch-insights (aggregate SQL; IST day boundaries).
 */
import { loadDispatchChoices } from '@/server/fleet-pages';
import { requireSuperAdmin } from '@/server/tenancy';
import { defaultRange } from '@/server/dispatch/insights';
import { DispatchInsightsClient } from './dispatch-insights-client';

export const metadata = { title: 'Platform · Dispatch insights' };
export const dynamic = 'force-dynamic';

export default async function DispatchInsightsPage() {
  await requireSuperAdmin();
  const { restaurants, cities } = await loadDispatchChoices();
  return (
    <div className="p-4 sm:p-6">
      <DispatchInsightsClient
        initialRange={defaultRange()}
        restaurants={restaurants}
        cities={cities}
      />
    </div>
  );
}
