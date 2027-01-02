/** Small promises of the customer pages. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }), usePathname: () => '/' }));
vi.mock('@/app/(customer)/cart-context', async (load) => ({
  ...(await load<object>()),
  useCart: () => ({ hydrated: true, clear: () => {}, lines: [{ id: 'l1', refId: 'm1', kind: 'item', branchId: 'b1', name: 'Biryani', unitPrice: 300, quantity: 1, variantName: 'Full', modifiersSummary: 'Raita' }], add: () => true, setQty: () => {}, remove: () => {} }),
}));
import { CheckoutForm } from '@/app/(customer)/checkout/checkout-form';
import { MenuItemCard, type MenuItemForCard } from '@/app/(customer)/menu/menu-item-card';
import { StorefrontHeroCarousel } from '@/components/storefront/hero-carousel';
import { fmtTime } from '@/server/operating-hours';
import { CuisineCard } from '@/app/(customer)/brand/[slug]/cuisine-card';
import { CustomerAuthShell } from '@/components/auth/customer/customer-auth-shell';

const card = { slug: 'a', name: 'A', cuisine: null, dishCount: 1, branchCount: 1, primaryCity: null, coverImageUrl: null, logoUrl: null };

it('without a photo of its own there is a neutral placeholder, not a picture of other food', () => {
  const html = renderToStaticMarkup(createElement(CuisineCard, card));
  expect(html).not.toContain('unsplash');
  expect(html).toContain('role="img"');
});

it('the login page does not boast a zero', () => {
  const html = (cuisinesCount: number) => renderToStaticMarkup(createElement(CustomerAuthShell, { title: 'x', subtitle: 'y', stats: { restaurantsLive: 3, cuisinesCount }, children: null } as never));
  expect(html(0)).not.toContain('Cuisines');
  expect(html(4)).toContain('Cuisines');
});

it('the checkout summary names the size and the add-ons', () => {
  const fulfillment = { restaurantSlug: 'a', branchName: 'Main', branchAddress: 'x', scheduledOrdersEnabled: true, selfPickupEnabled: false, dineInEnabled: false, reservationDiscountPct: 0 };
  const html = renderToStaticMarkup(createElement(CheckoutForm, { branchId: 'b1', customerId: 'c1', addresses: [], walletBalance: 0, loyaltyPoints: 0, fulfillment }));
  expect(html).toContain('Full • Raita');
});

describe('the dish card', () => {
  const size = (price: number, isAvailable = true) => ({ id: `v${price}`, name: 'S', price, isDefault: false, isAvailable });
  const text = (more: Partial<MenuItemForCard>) => renderToStaticMarkup(createElement(MenuItemCard, { branchId: 'b1', item: { id: 'x', name: 'Dal', price: 500, isVeg: true, spicyLevel: 0, prepTimeMin: 10, ...more } })).replace(/<[^>]+>/g, ' ');
  it('shows the lowest price of the sizes on sale, and the plain price without sizes', () => {
    expect(text({ variants: [size(300), size(180), size(90, false)] })).toMatch(/from ₹180/);
    expect(text({ variants: [size(300), size(180)], originalPrice: 600 })).not.toMatch(/₹(500|600)/);
    expect(text({ variants: [size(180)] })).not.toContain('from');
    expect(text({})).toMatch(/₹500/);
  });
  it('outside its hours says when it is served, and can be added only for later', () => {
    const closed = text({ notServed: 'Opens at 08:00 tomorrow' });
    expect(closed).toContain('Opens at 08:00 tomorrow');
    expect(closed).not.toMatch(/\bADD\b/i);
    const later = text({ notServed: 'Opens at 08:00 tomorrow', orderLater: true });
    expect(later).toContain('Opens at 08:00 tomorrow');
    expect(later).toContain('choose a time when it is served at checkout');
    expect(later).toMatch(/\bADD\b/i);
  });
  it('carries the marks the restaurant set', () => {
    expect(text({ isPopular: true })).toContain('Popular');
    expect(text({ isRecommended: true })).toContain('Recommended');
    expect(text({})).not.toMatch(/Popular|Recommended/);
  });
});

it('a video shows its still picture at phone size, not the original file', () => {
  const html = renderToStaticMarkup(createElement(StorefrontHeroCarousel, { slides: [{ mediaType: 'video', src: '', videoSrc: '/uploads/a.mp4', poster: '/uploads/a.jpg' }] } as never));
  expect(html).toContain('poster="/img/750/uploads/a.jpg"');
});

it('midnight at the end of a day is 12:00 AM', () => {
  expect([fmtTime(0), fmtTime(720), fmtTime(1439), fmtTime(1440)]).toEqual(['12:00 AM', '12:00 PM', '11:59 PM', '12:00 AM']);
});
