import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mocks ────────────────────────────────────────────────────────────────────
// `vi.mock` factories are hoisted above imports — share refs through vi.hoisted.
const { prismaMock, argon2Mock } = vi.hoisted(() => {
  return {
    prismaMock: {
      otpAttempt: {
        upsert: vi.fn(),
        findUnique: vi.fn(),
        update: vi.fn(),
        aggregate: vi.fn()
      },
      otpToken: {
        findFirst: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
        aggregate: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn()
      },
      // sendOtp looks up pre-launch test accounts; none by default.
      user: { findFirst: vi.fn().mockResolvedValue(null) },
      $transaction: vi.fn(async (ops: any[]) => Promise.all(ops))
    },
    argon2Mock: {
      hash: vi.fn().mockResolvedValue('hashed'),
      verify: vi.fn().mockResolvedValue(false)
    }
  };
});

vi.mock('@/server/db', () => ({ prisma: prismaMock }));
vi.mock('@/server/notifications', () => ({ notify: { sms: vi.fn().mockResolvedValue(undefined) } }));
vi.mock('@/server/log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
// argon2 hashing is slow and isn't what we're testing here
vi.mock('argon2', () => ({ default: argon2Mock }));
// getOtpMode() calls getPlatformSecurity(); without this mock it hits the real
// 2fa cache layer, whose async refresh rejects in the test env and surfaces as
// unhandled rejections that fail the CI unit-test run. Stub it (no DB).
vi.mock('@/server/2fa', () => ({
  getPlatformSecurity: vi.fn().mockResolvedValue({}),
  setPlatformSecurity: vi.fn().mockResolvedValue(undefined)
}));

import { sendOtp, verifyOtp, OtpRateLimitedError } from '@/server/otp';

const PHONE = '+919999999999';

function freshTracker(over: any = {}) {
  return {
    id: `${PHONE}:LOGIN`,
    phone: PHONE,
    purpose: 'LOGIN',
    ipAddress: null,
    sentCount: 0,
    attempts: 0,
    lockedUntil: null,
    createdAt: new Date(),
    ...over
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.otpAttempt.upsert.mockResolvedValue(freshTracker());
  prismaMock.otpAttempt.findUnique.mockResolvedValue(freshTracker());
  prismaMock.otpAttempt.update.mockResolvedValue(freshTracker());
  prismaMock.otpAttempt.aggregate.mockResolvedValue({ _sum: { sentCount: 0 } });
  prismaMock.otpToken.findFirst.mockResolvedValue(null);
  prismaMock.otpToken.count.mockResolvedValue(0);
  prismaMock.otpToken.create.mockResolvedValue({ id: 'tok' });
  prismaMock.otpToken.aggregate.mockResolvedValue({ _sum: { attempts: null } });
  prismaMock.otpToken.update.mockResolvedValue({});
  prismaMock.otpToken.updateMany.mockResolvedValue({ count: 0 });
});

describe('sendOtp — resend cooldown', () => {
  it('throws OtpRateLimitedError when a recent OTP exists within 45s', async () => {
    prismaMock.otpToken.findFirst.mockResolvedValueOnce({
      id: 'recent',
      phone: PHONE,
      createdAt: new Date(Date.now() - 5_000) // 5s ago, cooldown is 45s
    });
    await expect(sendOtp({ phone: PHONE })).rejects.toBeInstanceOf(OtpRateLimitedError);
  });
});

describe('sendOtp — per-phone window limits', () => {
  it('throws after 10 OTPs in the last hour', async () => {
    // findFirst returns null so cooldown passes.
    // First count() call = last hour; return 10.
    prismaMock.otpToken.count.mockResolvedValueOnce(10); // hourly
    await expect(sendOtp({ phone: PHONE })).rejects.toThrow(OtpRateLimitedError);
  });

  it('throws after 20 OTPs in the last day', async () => {
    // hourly returns 0, daily returns 20.
    prismaMock.otpToken.count
      .mockResolvedValueOnce(0)   // last hour
      .mockResolvedValueOnce(20); // last day
    await expect(sendOtp({ phone: PHONE })).rejects.toThrow(OtpRateLimitedError);
  });
});

describe('sendOtp — purpose normalization', () => {
  it("normalizes 'login' to the LOGIN enum on the OtpAttempt tracker id", async () => {
    await sendOtp({ phone: PHONE, purpose: 'login' });
    const upsertArgs = prismaMock.otpAttempt.upsert.mock.calls[0][0];
    expect(upsertArgs.where.id).toBe(`${PHONE}:LOGIN`);
    expect(upsertArgs.create.purpose).toBe('LOGIN');
  });

  it("normalizes 'LOGIN' to the LOGIN enum on the OtpAttempt tracker id", async () => {
    await sendOtp({ phone: PHONE, purpose: 'LOGIN' });
    const upsertArgs = prismaMock.otpAttempt.upsert.mock.calls[0][0];
    expect(upsertArgs.where.id).toBe(`${PHONE}:LOGIN`);
  });

  it("normalizes 'phone_verify' to PHONE_VERIFY", async () => {
    await sendOtp({ phone: PHONE, purpose: 'phone_verify' });
    const upsertArgs = prismaMock.otpAttempt.upsert.mock.calls[0][0];
    expect(upsertArgs.where.id).toBe(`${PHONE}:PHONE_VERIFY`);
  });
});

describe('verifyOtp — lockout after repeated failures', () => {
  it('locks the tracker after the 5th consecutive failed verification', async () => {
    // Tracker has 4 prior failures; this 5th wrong code should trigger lockout.
    prismaMock.otpAttempt.findUnique.mockResolvedValueOnce(freshTracker({ attempts: 4 }));
    prismaMock.otpToken.findFirst.mockResolvedValueOnce({
      id: 'tok',
      phone: PHONE,
      codeHash: 'hashed',
      attempts: 0,
      expiresAt: new Date(Date.now() + 60_000)
    });
    argon2Mock.verify.mockResolvedValueOnce(false);
    prismaMock.otpToken.updateMany.mockResolvedValueOnce({ count: 1 });
    prismaMock.otpAttempt.update.mockResolvedValueOnce(freshTracker({ attempts: 5 }));

    const ok = await verifyOtp({ phone: PHONE, code: '999999' });
    expect(ok).toBe(false);

    // The lockedUntil should have been written on the otpAttempt update.
    const updates = prismaMock.otpAttempt.update.mock.calls.map((c: any[]) => c[0]);
    const wrote = updates.find((u: any) => u.data && u.data.lockedUntil);
    expect(wrote).toBeTruthy();
    expect(updates[0].data.attempts).toEqual({ increment: 1 });
  });
});

describe('sendOtp — code length', () => {
  const sentCode = () => argon2Mock.hash.mock.calls[0]![0] as string;

  it('is 6 digits unless 4 are asked for, so rider app 1.2.0 keeps working', async () => {
    await sendOtp({ phone: PHONE });
    expect(sentCode()).toMatch(/^\d{6}$/);
  });

  it('is 4 digits when asked for', async () => {
    await sendOtp({ phone: PHONE, digits: 4 });
    expect(sentCode()).toMatch(/^\d{4}$/);
  });

  it('stops 4-digit codes for a number after 20 tries in a day', async () => {
    prismaMock.otpToken.aggregate.mockResolvedValue({ _sum: { attempts: 20 } });
    await expect(sendOtp({ phone: PHONE, digits: 4 })).rejects.toThrow('Too many codes were tried');
    expect(prismaMock.otpToken.create).not.toHaveBeenCalled();
    await expect(sendOtp({ phone: PHONE })).resolves.toMatchObject({ ok: true });
  });
});
