import { it, expect, vi } from 'vitest';
vi.mock('@/server/db', () => ({ prisma: {} }));
vi.mock('@/server/tenancy', () => ({ accessibleSet: vi.fn() }));
import { authorizeRealtimeChannel } from '@/server/realtime-authz';

it.each([['SUPER_ADMIN', true], ['ADMIN_ASSIST', true], ['DEVELOPER', false], ['QA', false], ['GUEST', false], ['ADMIN', false], ['RIDER', false], ['CUSTOMER', false]])(
  'live rider map updates: %s → %s', async (role, ok) => {
    expect(await authorizeRealtimeChannel({ id: 'u', role: role as never }, 'platform:riders')).toBe(ok);
  });
