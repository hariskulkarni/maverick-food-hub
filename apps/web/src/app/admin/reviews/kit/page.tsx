/**
 * /admin/reviews/kit — printable review QR kit: A5 table tent + A6 packaging
 * insert with the restaurant's branding and compliant copy (no incentives).
 * The QR is a REVIEW-type QrCode: /qr/<code> counts the scan and opens a
 * tracked feedback page where the Google button is shown at every rating.
 */
import { requireTenantAdmin } from '@/server/tenancy';
import { loadReviewKit } from '@/server/guest-pages';
import { KitClient } from './kit-client';

export const metadata = { title: 'Admin · Review QR kit' };
export const dynamic = 'force-dynamic';

export default async function ReviewKitPage() {
  return <KitClient {...(await loadReviewKit(await requireTenantAdmin()))} />;
}
