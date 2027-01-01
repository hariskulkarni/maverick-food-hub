import { expect, it, vi } from 'vitest';
let stored: Record<string, unknown> = {};
vi.mock('@/server/db', () => ({ prisma: {} }));
vi.mock('@/server/2fa', () => ({ getPlatformSecurity: async () => stored, setPlatformSecurity: vi.fn() }));
import { getRiderReferralBonus } from '@/server/platform-settings';

it('the referral bonus is 500 until another amount is stored', async () => {
  const read = (v?: unknown) => { stored = { riderReferralBonus: v }; return getRiderReferralBonus(); };
  expect([await read(), await read(750), await read(0), await read('x')]).toEqual([500, 750, 500, 500]);
});
