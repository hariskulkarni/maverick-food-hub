import { describe, expect, it } from 'vitest';
import { screenFor } from '../../../admin-native/lib/screen-for';

const owner = { role: 'ADMIN' } as const;
const team = { role: 'SUPER_ADMIN' } as const;

describe('links that open the admin app', () => {
  it('opens the screen of a website path, an address or an app link', () => {
    expect(screenFor('/admin/orders', owner)).toBe('/r/orders');
    expect(screenFor('/admin/orders/abc-1?x=1', owner)).toBe('/r/orders/abc-1');
    expect(screenFor('flavrlyadmin://admin/orders/abc', owner)).toBe('/r/orders/abc');
    expect(screenFor('https://portal.flavrly.in/platform/approvals', team)).toBe('/p/approvals');
    expect(screenFor('/platform/live-ops', team)).toBe('/p/live');
    expect(screenFor('/kitchen', owner)).toBe('/r/orders');
    expect(screenFor('/platform/rider-sos', team)).toBe('/p/riders/sos');
    expect(screenFor('/admin/safety', owner)).toBe('/r/riders/sos');
    expect(screenFor('/platform/riders/devices', team)).toBe('/p/fleet/phones');
    expect(screenFor('/platform/restaurants/new', team)).toBe('/p/setup/new');
    expect(screenFor('/alerts', owner)).toBe('/alerts');
  });

  it('goes to the home tab for an area that the app does not have', () => {
    expect(screenFor('/platform/new-area', team)).toBe('/p/home');
    expect(screenFor('/admin/new-area', owner)).toBe('/r/home');
  });

  it('never opens the area of the other kind of account, or an unknown path', () => {
    expect(screenFor('/platform/orders', owner)).toBeNull();
    expect(screenFor('/admin/orders', team)).toBeNull();
    for (const link of ['', '/', 'flavrlyadmin://', '/r/orders', 'https://example.com/login', '/administrator']) expect(screenFor(link, team)).toBeNull();
  });
});
