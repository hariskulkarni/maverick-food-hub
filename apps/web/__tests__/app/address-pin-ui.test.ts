/** A saved address without a map position says so and offers the way to add it; checkout links straight to it. */
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

import { AddressesClient, type AddressRow } from '@/app/(customer)/profile/addresses/addresses-client';

const row = (o: Partial<AddressRow>): AddressRow => ({
  id: 'a1', label: 'Home', line1: '1 Road', line2: null, city: 'Guntur', state: null, postalCode: '522002', country: 'IN', latitude: 16.3, longitude: 80.4,
  isDefault: true, landmark: null, floor: null, instructions: null, labelType: null, labelName: null, ...o,
});
const html = (a: AddressRow) => renderToStaticMarkup(createElement(AddressesClient, { addresses: [a] }));

describe('address without a map position', () => {
  it('is marked, with a button to set it; one with a position is not', () => {
    expect(html(row({ latitude: null, longitude: null }))).toMatch(/Not on the map yet[\s\S]*Set on map/);
    expect(html(row({}))).not.toMatch(/on the map|Set on map/);
  });

  it('checkout links from the refusal to that address and back', () => {
    const form = readFileSync('src/app/(customer)/checkout/checkout-form.tsx', 'utf8');
    expect(form).toMatch(/zoneBlock\.reason === 'PIN_REQUIRED'[\s\S]{0,120}setPinHref/);
    expect(form).toMatch(/setPinHref = `\/profile\/addresses\?edit=\$\{encodeURIComponent\(addressId\)\}&next=/);
  });
});
