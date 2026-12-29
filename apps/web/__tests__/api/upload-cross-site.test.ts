import { describe, it, expect, vi } from 'vitest';

/** These POSTs are excluded from the middleware matcher, so each must refuse cross-site calls itself. */
const auth = vi.hoisted(() => vi.fn(async () => null));
vi.mock('@/server/auth', () => ({ auth }));

import { POST as upload } from '@/app/api/admin/upload/route';
import { POST as menuImport } from '@/app/api/admin/menu/import/route';
import { POST as menuApply } from '@/app/api/admin/menu/import/apply/route';

describe('uploads outside the middleware', () => {
  it.each([
    ['upload', upload],
    ['menu/import', menuImport],
    ['menu/import/apply', menuApply],
  ])('%s refuses a cross-site call before looking at the session', async (path, post) => {
    const res = await post(new Request(`http://localhost/api/admin/${path}`, {
      method: 'POST', headers: { 'sec-fetch-site': 'cross-site' }, body: 'x',
    }) as any);
    expect(res.status).toBe(403);
    expect(auth).not.toHaveBeenCalled();
  });
});
