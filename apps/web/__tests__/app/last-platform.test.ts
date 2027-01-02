/** Small rules of the platform pages, and the page nginx shows during an update. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh() {}, replace() {}, push() {} }), useSearchParams: () => new URLSearchParams(), usePathname: () => '/platform' }));

import { validateBranch, validateIdentity, validateRiders } from '@/app/platform/restaurants/new/wizard-client';
import { RestaurantsExplorer } from '@/app/platform/restaurants/explorer';
import { RiderShiftsClient } from '@/app/platform/rider-shifts/rider-shifts-client';
import { AppReleasesClient } from '@/app/platform/app-releases/app-releases-client';

it('the new-restaurant steps use the limits of the service', () => {
  const branch = {
    name: 'Main', line1: 'Road 1', city: 'Hyderabad', postalCode: '500001', latitude: '17.4', longitude: '78.4',
    fssaiLicenseNumber: '12345678901234', fssaiExpiresOn: '2099-01-01', serviceRadiusKm: 7, taxRatePct: 5, baseDeliveryFee: 40, perKmDeliveryFee: 8, packagingFee: 20,
  };
  const issues = (over: object) => validateBranch({ ...branch, ...over } as never);
  expect(issues({})).toEqual([]);
  for (const wrong of [{ serviceRadiusKm: 90 }, { serviceRadiusKm: 0.4 }, { baseDeliveryFee: 2001 }, { perKmDeliveryFee: 201 }, { packagingFee: 1001 }, { packagingFee: NaN }]) {
    expect(issues(wrong), JSON.stringify(wrong)).toHaveLength(1);
  }
});

it('the commission of a new restaurant is 0 to 50 percent', () => {
  const issues = (commissionPct: number) => validateIdentity({ name: 'Test Kitchen', slug: 'testkitchen', cuisine: 'Indian', contactPhone: '', contactEmail: '', commissionPct } as never).filter((i) => i.startsWith('Commission'));
  expect([0, 50].flatMap(issues)).toEqual([]);
  for (const wrong of [-1, 50.5, NaN]) expect(issues(wrong), String(wrong)).toHaveLength(1);
});

it('a rider needs an Indian mobile number, once, however it is written', () => {
  const n = '9'.repeat(10);
  const rows = (...phones: string[]) => phones.map((phone) => ({ phone, name: '', vehicleType: 'BIKE' })) as never;
  expect(validateRiders(rows(n))).toEqual([]);
  expect(validateRiders(rows('1234567'))).toHaveLength(1);
  expect(validateRiders(rows(n, `+91 ${n}`))).toHaveLength(1);
});

it('Reorder and the no-show check are shown only to those who may use them', () => {
  const list = (canManage: boolean) => renderToStaticMarkup(createElement(RestaurantsExplorer, { initial: [], cuisines: [], filters: { status: '', q: '', cuisine: '' }, canOpen: true, canRequest: true, canManage }));
  expect([list(true).includes('Reorder'), list(false).includes('Reorder')]).toEqual([true, false]);
  const shifts = (canSweep: boolean) => renderToStaticMarkup(createElement(RiderShiftsClient, { initial: [], canSweep }));
  expect([shifts(true).includes('no-show'), shifts(false).includes('no-show')]).toEqual([true, false]);
});

it('a release that cannot be downloaded is not shown as live', () => {
  const release = { id: 'r', platform: 'ANDROID', channel: 'STABLE', versionName: '1.0', versionCode: 1, isActive: true, publishedAt: '2027-01-01T00:00:00Z' };
  const html = (broken: boolean) => renderToStaticMarkup(createElement(AppReleasesClient, { app: 'rider', initial: [{ ...release, broken }] as never }));
  expect(html(false)).toContain('Live: v');
  expect(html(true)).toContain('Download broken');
  expect(html(true)).not.toContain('Live: v');
});

it('nginx shows a page that reloads itself while the app restarts', () => {
  const deploy = (f: string) => readFileSync(path.join(__dirname, '../../../../deploy', f), 'utf8');
  const conf = deploy('nginx.conf');
  expect(conf).toContain('error_page 502 503 /updating.html;'); // no "=", so the status stays 502 or 503
  expect(conf).not.toContain('proxy_intercept_errors on'); // the maintenance page of the app passes as it is
  const page = deploy('updating.html');
  expect(page).toContain('http-equiv="refresh"');
  expect(page).toMatch(/[\u0C00-\u0C7F]/);
  expect(page).not.toMatch(/<script|(src|href)=/);
});
