import { DELIVERY_PRESETS } from '@/lib/onboarding/delivery-presets';
import { MENU_TEMPLATES } from '@/lib/onboarding/menu-templates';
import { ONBOARDING_STEPS } from '@/lib/onboarding/steps';
import { onboardingData } from '@/server/onboarding-data';
import { qrPngDataUrl, qrScanUrl } from '@/server/qr-image';
import { PUBLIC_SITE } from '@/server/restaurant-settings';
import { tenantAdminOrError } from '@/server/tenancy';

export const dynamic = 'force-dynamic';

/** GET /api/app/admin/settings/setup : the guided setup, as on /admin/onboarding. The storefront's own settings come with /api/app/admin/settings. */
export async function GET() {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const { storefront: _, qrCode, ...data } = await onboardingData(restaurant);
  const qr = qrCode ? { url: qrScanUrl(qrCode), image: await qrPngDataUrl(qrScanUrl(qrCode), 600) } : null;
  return Response.json({ ...data, qr, site: PUBLIC_SITE(), stepList: ONBOARDING_STEPS, menuTemplates: MENU_TEMPLATES, deliveryPresets: DELIVERY_PRESETS }, { headers: { 'Cache-Control': 'no-store' } });
}
