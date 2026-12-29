/** Parallel guesses share one limit: 5 comparisons per code, then the lockout; and one code signs in once. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const tick = () => new Promise((r) => setTimeout(r, 1));
  const s = { tracker: null as any, tokens: [] as any[], compared: 0 };
  const apply = (o: any, d: any) => { for (const k in d) o[k] = d[k]?.increment ? (o[k] ?? 0) + d[k].increment : d[k]; };
  const prisma = {
    otpAttempt: {
      upsert: async ({ create }: any) => { s.tracker ??= { attempts: 0, lockedUntil: null, ...create }; return { ...s.tracker }; },
      findUnique: async () => { await tick(); return s.tracker && { ...s.tracker }; },
      update: async ({ data }: any) => { await tick(); apply(s.tracker, data); return { ...s.tracker }; },
    },
    otpToken: {
      findFirst: async ({ where }: any) => { await tick(); const t = s.tokens.filter((x) => where.consumedAt === undefined || !x.consumedAt).at(-1); return t ? { ...t } : null; },
      count: async () => 0,
      create: async ({ data }: any) => { const t = { id: String(s.tokens.length), attempts: 0, consumedAt: null, createdAt: new Date(), ...data }; s.tokens.push(t); return t; },
      update: async ({ where, data }: any) => { await tick(); apply(s.tokens.find((t) => t.id === where.id), data); },
      updateMany: async ({ where, data }: any) => {
        await tick();
        const hit = s.tokens.filter((t) => (!where.id || t.id === where.id) && !t.consumedAt && (!where.attempts || t.attempts < where.attempts.lt));
        hit.forEach((t) => apply(t, data));
        return { count: hit.length };
      },
    },
    user: { findFirst: async () => null },
    $transaction: async (a: any[]) => Promise.all(a),
  };
  return { s, prisma, tick };
});
vi.mock('@/server/db', () => ({ prisma: h.prisma }));
vi.mock('@/server/notifications', () => ({ notify: { sms: async () => ({ ok: true }), whatsapp: vi.fn() } }));
vi.mock('@/server/2fa', () => ({ getPlatformSecurity: async () => ({}), setPlatformSecurity: vi.fn() }));
vi.mock('argon2', () => ({ default: { hash: async (c: string) => c, verify: async (hash: string, c: string) => { h.s.compared++; await h.tick(); return hash === c; } } }));

import { sendOtp, verifyOtp } from '@/server/otp';

const phone = '9999900001';
beforeEach(() => { h.s.tracker = null; h.s.tokens.length = 0; h.s.compared = 0; });

describe('verifyOtp under parallel guesses', () => {
  it('compares 5 guesses at most and then locks the number, even for the right code', async () => {
    const { devCode } = await sendOtp({ phone });
    const wrong = Array.from({ length: 119 }, (_, i) => String(100000 + i)).filter((c) => c !== devCode);
    const r = await Promise.all([...wrong, devCode!].map((code) => verifyOtp({ phone, code })));
    expect(h.s.compared).toBe(5);
    expect(r.some(Boolean)).toBe(false);
    expect(h.s.tracker.lockedUntil.getTime()).toBeGreaterThan(Date.now() + 29 * 60_000);
    expect(await verifyOtp({ phone, code: devCode! })).toBe(false);
  });
  it('one code signs in once', async () => {
    const { devCode } = await sendOtp({ phone });
    const r = await Promise.all([1, 2, 3].map(() => verifyOtp({ phone, code: devCode! })));
    expect(r.filter(Boolean)).toHaveLength(1);
  });
});
