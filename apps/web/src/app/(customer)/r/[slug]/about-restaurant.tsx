import { realPhone } from '@/lib/brand-sample';
import { safeMediaUrl } from '@/lib/safe-media-url';

interface Props {
  restaurant: { name: string; legalName?: string | null; gstin?: string | null };
  branch: {
    line1: string; city: string; state?: string | null; postalCode: string;
    phone?: string | null; fssaiLicenseImageUrl?: string | null; fssaiLicenseHolder?: string | null;
  };
  /** From publicFssai: null when customers may not see it as a valid licence. */
  licenseNumber: string | null;
}

/**
 * Who sells the food: the details the e-commerce and FSSAI rules ask for before purchase.
 * The phone is the branch's own line, the one customers call about an order. The restaurant's
 * contact phone is not shown: it comes from the application and can be the owner's private number.
 */
export function AboutRestaurant({ restaurant, branch, licenseNumber }: Props) {
  const phone = realPhone(branch.phone);
  const scan = safeMediaUrl(branch.fssaiLicenseImageUrl);
  const row = (label: string, value: React.ReactNode) => (
    <div>
      <dt className="inline font-medium text-foreground">{label}</dt>{' '}
      <dd className="inline" translate="no">{value}</dd>
    </div>
  );
  return (
    <section className="border-t bg-muted/30" aria-labelledby="about-restaurant">
      <div className="container py-6 text-xs text-muted-foreground">
        <h2 id="about-restaurant" className="text-sm font-semibold text-foreground">About this restaurant</h2>
        <dl className="mt-2 space-y-1">
          {row('Business name:', restaurant.legalName?.trim() || restaurant.name)}
          {row('Address:', [branch.line1, branch.line1.trim().toLowerCase().endsWith(branch.city.trim().toLowerCase()) ? '' : branch.city, [branch.state, branch.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', '))}
          {phone && row('Customer care:', <a href={`tel:${phone.replace(/[^+\d]/g, '')}`} className="inline-flex min-h-11 items-center text-primary underline underline-offset-2 sm:min-h-0">{phone}</a>)}
          {restaurant.gstin?.trim() && row('GSTIN:', restaurant.gstin.trim())}
          {licenseNumber && row('FSSAI licence:', licenseNumber)}
          {licenseNumber && branch.fssaiLicenseHolder && row('Licensed to:', branch.fssaiLicenseHolder)}
        </dl>
        {licenseNumber && scan && (
          <a href={scan} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-11 items-center text-primary underline underline-offset-2 sm:min-h-0">View licence</a>
        )}
      </div>
    </section>
  );
}
