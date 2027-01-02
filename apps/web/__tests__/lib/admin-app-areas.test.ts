import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROLE_CAPABILITIES, pageGateFor } from '@/server/permissions';
import { areaOf, areasFor, pinned, readPins, searchAreas, standardActions, togglePin } from '../../../admin-native/lib/areas';

const owner = { role: 'ADMIN' as const, can: [] as string[] };
const staff = (role: 'SUPER_ADMIN' | 'ADMIN_ASSIST' | 'GUEST') => ({ role, can: [...ROLE_CAPABILITIES[role]] as string[] });
const ids = (list: { id: string }[]) => list.map((a) => a.id);

describe('areas of the admin app', () => {
  it('shows a restaurant admin only the restaurant, and the team only the platform', () => {
    expect(areasFor(owner).every((a) => a.to.startsWith('/r/') || a.to === '/alerts')).toBe(true);
    expect(areasFor(staff('SUPER_ADMIN')).every((a) => a.to.startsWith('/p/') || a.to === '/alerts')).toBe(true);
  });

  it('hides what the role may not open', () => {
    expect(ids(areasFor(staff('SUPER_ADMIN')))).toEqual(expect.arrayContaining(['orders', 'approvals', 'live', 'restaurants', 'riders']));
    expect(ids(areasFor({ role: 'GUEST', can: ['platform:view'] }))).toEqual(['home', 'alerts', 'account']);
    for (const a of areasFor({ role: 'DEVELOPER', can: ['platform:view', 'ops:read'] })) expect([undefined, 'ops:read']).toContain(a.needs);
  });

  it('asks for the same capability as the page of the website', () => {
    const page: Record<string, string> = { orders: '/platform/orders', attention: '/platform/live-ops', approvals: '/platform/approvals', live: '/platform/live', restaurants: '/platform/restaurants', riders: '/platform/riders', applications: '/platform/riders', sos: '/platform/rider-sos' };
    const gated = areasFor(staff('SUPER_ADMIN')).filter((a) => a.needs);
    expect(ids(gated).sort()).toEqual(Object.keys(page).sort());
    for (const a of gated) expect(a.needs, a.id).toBe(pageGateFor(page[a.id]!));
  });

  it('leads only to screens that exist', () => {
    const app = join(__dirname, '../../../admin-native/app');
    const exists = (to: string) => [to, to.replace(/^\/([rp])\//, '/$1/(tabs)/')].some((p) => existsSync(join(app, `${p}.tsx`)) || existsSync(join(app, p, 'index.tsx')));
    for (const me of [owner, staff('SUPER_ADMIN')]) for (const a of [...areasFor(me), ...standardActions(me, '')]) expect(exists(a.to), a.to).toBe(true);
  });

  it('marks the area of the open screen', () => {
    const areas = areasFor(owner);
    expect(areaOf('/r/menu/dish', areas)?.id).toBe('menu');
    expect(areaOf('/r/menu/copy', areas)?.id).toBe('copy');
    expect(areaOf('/r/menuboard', areas)).toBeUndefined();
  });

  it('finds an area by any word, in English and as it is shown', () => {
    const areas = areasFor(owner);
    expect(ids(searchAreas(areas, '  sold OUT '))).toEqual(['menu']);
    expect(ids(searchAreas(areas, 'menu undo'))).toEqual(['history']);
    expect(ids(searchAreas(areas, 'బ్రాంచ్', (x) => (x === 'Branches' ? 'బ్రాంచ్‌లు' : x)))).toEqual(['branches']);
    expect(searchAreas(areas, 'payroll')).toEqual([]);
    expect(searchAreas(areas, '')).toHaveLength(areas.length);
  });

  it('keeps favourites in order, and drops those the account lost', () => {
    const pins = togglePin(togglePin(['orders'], 'approvals'), 'riders');
    expect(pins).toEqual(['orders', 'approvals', 'riders']);
    expect(togglePin(pins, 'orders')).toEqual(['approvals', 'riders']);
    expect(ids(pinned(areasFor({ role: 'QA', can: ['ops:read'] }), pins))).toEqual(['orders']);
    expect(readPins('{"a":1}')).toEqual([]);
    expect(readPins('not json')).toEqual([]);
    expect(readPins('["menu",3]')).toEqual(['menu']);
  });

  it('offers quick actions by role, without the screen that is open', () => {
    expect(standardActions(owner, '/r/home').map((a) => a.label)).toEqual(['Pause or resume a branch', 'New dish', 'Mark a dish sold out', 'Live map']);
    expect(standardActions(owner, '/r/riders').map((a) => a.label)).not.toContain('Live map');
    expect(standardActions(staff('SUPER_ADMIN'), '/p/home').map((a) => a.label)).toEqual(['Approvals', 'Find an order', 'Find a restaurant', 'Live map']);
    expect(standardActions({ role: 'GUEST', can: [] }, '/p/home')).toEqual([]);
  });
});
