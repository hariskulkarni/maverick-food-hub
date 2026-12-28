/** Nothing charges the customer for a tip after checkout, so the route refuses every one and writes nothing. */
import { describe, it, expect, vi } from 'vitest';

let session: { user: { id: string } } | null;
vi.mock('@/server/auth', () => ({ auth: async () => session }));
// Any database call would throw: the mock has no models.
vi.mock('@/server/db', () => ({ prisma: {} }));

import { POST } from '@/app/api/orders/[id]/tip/route';

describe('tip route', () => {
  it('401 when signed out', async () => { session = null; expect((await POST()).status).toBe(401); });
  it('refuses a signed-in customer and says nothing was charged', async () => {
    session = { user: { id: 'c1' } };
    const res = await POST();
    expect(res.status).toBe(409);
    expect(await res.text()).toContain('Nothing was charged');
  });
});
