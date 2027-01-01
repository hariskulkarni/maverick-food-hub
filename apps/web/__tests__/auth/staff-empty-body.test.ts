import { expect, it, vi } from 'vitest';

vi.mock('@/server/db', () => ({ prisma: {} }));
vi.mock('@/server/http/rate-limit', () => ({ rateLimit: async () => ({ ok: true }) }));

import { POST as enroll } from '@/app/api/auth/staff/enroll/route';
import { POST as precheck } from '@/app/api/auth/staff/precheck/route';
import { POST as changePassword } from '@/app/api/auth/staff/change-password/route';

it.each([['enroll', enroll], ['precheck', precheck], ['change-password', changePassword]])('staff %s: a request that holds only null is a clear no, not an error', async (_, post) => {
  const res = await post(new Request('http://x', { method: 'POST', body: 'null' }) as never);
  expect([res.status, await res.json()]).toEqual([200, { ok: false }]);
});
