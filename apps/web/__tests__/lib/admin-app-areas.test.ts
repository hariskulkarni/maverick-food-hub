import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROLE_CAPABILITIES, pageGateFor } from '@/server/permissions';
import { areaOf, areasFor, pinned, readPins, searchAreas, standardActions, togglePin } from '../../../admin-native/lib/areas';
import { screenFor } from '../../../admin-native/lib/screen-for';

const owner = { role: 'ADMIN' as const, can: [] as string[] };
const staff = (role: 'SUPER_ADMIN' | 'ADMIN_ASSIST' | 'GUEST') => ({ role, can: [...ROLE_CAPABILITIES[role]] as string[] });
const app = join(__dirname, '../../../admin-native/app');
const exists = (to: string) => {
  let dirs = [app];
  const parts = to.split('/').filter(Boolean);
  for (const [i, part] of parts.entries()) {
    const here = dirs.flatMap((d) => [d, join(d, '(tabs)')]).filter((d) => existsSync(d));
    const names = [part, ...here.flatMap((d) => readdirSync(d)).filter((f) => f.startsWith('[')).map((f) => f.replace('.tsx', ''))];
    if (i === parts.length - 1 && here.some((d) => names.some((n) => existsSync(join(d, `${n}.tsx`)) || existsSync(join(d, n, 'index.tsx'))))) return true;
    dirs = here.flatMap((d) => names.map((n) => join(d, n))).filter((d) => existsSync(d));
  }
  return false;
};
/** Every page of the staff website, as a path. */
const pages = ['admin', 'platform'].flatMap((d) => (readdirSync(join(__dirname, '../../src/app', d), { recursive: true }) as string[])
  .filter((f) => f.endsWith('/page.tsx') && !f.includes('[...')).map((f) => `/${d}/${f.slice(0, -'/page.tsx'.length)}`.replace(/\/\([^/]*\)/g, '')));
const screenOf = (page: string) => screenFor(page.replace(/\[[^\]]*\]/g, 'x1'), { role: page.startsWith('/admin') ? 'ADMIN' : 'SUPER_ADMIN' });
const ids = (list: { id: string }[]) => list.map((a) => a.id);

describe('areas of the admin app', () => {
  it('shows a restaurant admin only the restaurant, and the team only the platform', () => {
    expect(areasFor(owner).every((a) => a.to.startsWith('/r/') || a.to === '/alerts')).toBe(true);
    expect(areasFor(staff('SUPER_ADMIN')).every((a) => a.to.startsWith('/p/') || a.to === '/alerts')).toBe(true);
  });

  it('hides what the role may not open', () => {
    expect(ids(areasFor(staff('SUPER_ADMIN')))).toEqual(expect.arrayContaining(['orders', 'approvals', 'live', 'restaurants', 'riders']));
    expect(ids(areasFor({ role: 'GUEST', can: ['platform:view'] }))).toEqual(['home', 'report-bug', 'alerts', 'account']);
    for (const a of areasFor({ role: 'DEVELOPER', can: ['platform:view', 'ops:read'] })) expect([undefined, 'ops:read']).toContain(a.needs);
  });

  it('asks for the same capability as the page of the website', () => {
    // These website pages check more than their entry in PLATFORM_PAGE_GATES, or an area of the app is only a part of a page.
    const own: Record<string, string> = { attention: pageGateFor('/platform/live-ops'), applications: pageGateFor('/platform/riders'), money: 'finance:read', settlements: 'platform:admin', setup: pageGateFor('/platform/restaurants'), 'new-restaurant': 'restaurants:write', 'training-progress': 'riders:read' };
    for (const a of [...areasFor(staff('SUPER_ADMIN')), ...areasFor(staff('ADMIN_ASSIST'))].filter((x) => x.needs)) {
      const gates = own[a.id] ? [own[a.id]] : pages.filter((p) => screenOf(p) === a.to).map((p) => pageGateFor(p));
      expect(gates, a.id).toContain(a.needs);
    }
  });

  it('leads only to screens that exist', () => {
    for (const me of [owner, staff('SUPER_ADMIN'), staff('ADMIN_ASSIST')]) for (const a of [...areasFor(me), ...standardActions(me, '')]) expect(exists(a.to), a.to).toBe(true);
  });

  it('has a screen for every page of the staff website', () => {
    for (const page of pages) {
      const screen = screenOf(page);
      expect(screen, page).not.toMatch(/^\/[rp]\/home$/);
      expect(exists(screen!), `${page} ${screen}`).toBe(true);
    }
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
