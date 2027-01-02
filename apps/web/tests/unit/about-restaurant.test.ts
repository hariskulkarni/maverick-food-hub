import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AboutRestaurant } from '@/app/(customer)/r/[slug]/about-restaurant';

const branch = { line1: '1 Test Road', city: 'Testpur', state: 'Test State', postalCode: '000000', phone: null, fssaiLicenseImageUrl: '/uploads/food-licenses/x.jpg', fssaiLicenseHolder: 'Test Holder' };
const html = (restaurant: object, over: object, licenseNumber: string | null) =>
  renderToStaticMarkup(createElement(AboutRestaurant, { restaurant: { name: 'Test Kitchen', ...restaurant }, branch: { ...branch, ...over }, licenseNumber }));

describe('About this restaurant', () => {
  it('shows name, address, branch phone, GSTIN and licence', () => {
    const h = html({ legalName: 'Test Foods', gstin: 'TESTGSTIN' }, { phone: '0000 000000' }, '10000000000000');
    for (const text of ['Test Foods', '1 Test Road, Testpur, Test State 000000', 'tel:0000000000', 'TESTGSTIN', '10000000000000', 'Test Holder', 'View licence']) expect(h).toContain(text);
  });
  it('hides an invented sample phone and does not repeat the town', () => {
    const h = html({}, { phone: '+91 80012 34567', line1: '1 Test Road, Testpur' }, null);
    expect(h).not.toContain('Customer care');
    expect(h).toContain('1 Test Road, Testpur, Test State 000000');
  });
  it('never shows the contact phone, and no licence or photo that is not valid', () => {
    const h = html({ contactPhone: '1111111111' }, {}, null);
    expect(h).toContain('Test Kitchen');
    expect(h).not.toMatch(/1111111111|Customer care|FSSAI|Test Holder|View licence|x\.jpg/);
  });
});
