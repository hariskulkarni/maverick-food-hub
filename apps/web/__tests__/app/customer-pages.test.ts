/** Small promises of the customer pages. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }), usePathname: () => '/' }));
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
