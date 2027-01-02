import { beforeEach, expect, it, vi } from 'vitest';

const tenancy = vi.hoisted(() => ({ accessibleSet: vi.fn() }));
vi.mock('@/server/db', () => ({ prisma: {} }));
vi.mock('@/server/tenancy', () => tenancy);
import { authorizeRealtimeChannel, changesChannels } from '@/server/realtime-authz';

const user = (role: string) => ({ id: 'u', role: role as never });
beforeEach(() => vi.resetAllMocks());

it.each([['SUPER_ADMIN', true], ['ADMIN_ASSIST', true], ['GUEST', false], ['ADMIN', false], ['KITCHEN', false], ['RIDER', false], ['CUSTOMER', false]])(
  'platform change feed: %s → %s', async (role, ok) => {
    expect(await authorizeRealtimeChannel(user(role), 'platform:changes')).toBe(ok);
  });

const at = (id: string, more = {}) => [id, { role: 'ADMIN', branchIds: null, restaurant: { id, parentId: null }, ...more }] as const;

it('a restaurant admin hears each own group once, a login limited to some branches none', async () => {
  tenancy.accessibleSet.mockResolvedValueOnce(new Map([at('root'), at('child', { restaurant: { id: 'child', parentId: 'root' } }), at('other')]));
  expect(await changesChannels(user('ADMIN'))).toEqual(['group:root:changes', 'group:other:changes']);
  tenancy.accessibleSet.mockResolvedValueOnce(new Map([at('root', { branchIds: ['b1', 'b2'] }), at('kitchenOnly', { role: 'KITCHEN' })]));
  expect(await changesChannels(user('ADMIN'))).toEqual([]);
});

it('the feed of a group is refused to a login limited to some branches, and to another restaurant', async () => {
  tenancy.accessibleSet.mockResolvedValue(new Map([at('root', { branchIds: ['b1'] }), at('other')]));
  expect(await authorizeRealtimeChannel(user('ADMIN'), 'group:root:changes')).toBe(false);
  expect(await authorizeRealtimeChannel(user('ADMIN'), 'group:stranger:changes')).toBe(false);
  expect(await authorizeRealtimeChannel(user('ADMIN'), 'group:other:changes')).toBe(true);
});

it('nobody else is led to a restaurant feed', async () => {
  for (const role of ['CUSTOMER', 'RIDER', 'KITCHEN']) expect(await changesChannels(user(role))).toEqual(['platform:changes']);
});
