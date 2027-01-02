import { expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

const load = vi.hoisted(() => vi.fn());
vi.mock('@/server/tenancy', () => ({ requireTenantAdmin: async () => ({ id: 'r1', name: 'Spice', slug: 'spice' }) }));
vi.mock('@/server/coupon-campaigns', () => ({ loadCampaignPoster: load }));

import QrPosterPage from '@/app/admin/coupon-campaigns/[id]/qr-poster/page';

const poster = (minOrderAmount: number | null) => {
  load.mockResolvedValue({
    name: 'Bill code', channel: 'DINE_IN_TO_ONLINE', discountType: 'FIXED', discountValue: 50, maxDiscount: null, minOrderAmount,
    perUserLimit: 0, validFrom: new Date('2026-12-30T00:00:00Z'), expiresAt: null, code: 'HOME50', url: 'https://x.test/r/spice', qr: 'data:,'
  });
  return QrPosterPage({ params: Promise.resolve({ id: 'c1' }) }).then(renderToStaticMarkup);
};

it('small print: a minimum of 0 is a sentence, never a bare 0', async () => {
  expect(await poster(0)).toMatch(/space-y-0\.5"><div>Minimum order [^<]*0/);
  expect(await poster(299)).toContain('299');
  expect(await poster(null)).not.toContain('Minimum order');
});
