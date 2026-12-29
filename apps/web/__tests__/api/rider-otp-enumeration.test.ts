/**
 * Lead item 8: /api/rider/auth/request-otp must not reveal whether a phone is a
 * registered rider (the old 404 not_a_rider enabled phone enumeration). A
 * non-rider gets the same 200 shape and no code is sent.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { db, sendOtp, configured } = vi.hoisted(() => ({
  configured: { on: true },
  db: { user: { findUnique: vi.fn(), findFirst: vi.fn(async () => null) } },
  sendOtp: vi.fn(async () => ({ ok: true })),
}));
vi.mock('@/server/db', () => ({ prisma: db }));
vi.mock('@/server/otp', () => ({ sendOtp, otpSendConfigured: () => configured.on, OtpRateLimitedError: class extends Error {}, OtpDeliveryError: class extends Error {} }));

import { setRateLimitStore } from '@/server/http/rate-limit';
import { POST } from '@/app/api/rider/auth/request-otp/route';
const call = (phone: string) => POST(new Request('http://x/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone }) }) as any);

beforeEach(() => {
  vi.clearAllMocks();
  configured.on = true;
  const hits = new Map<string, number>();
  setRateLimitStore({ hit: async (k) => { hits.set(k, (hits.get(k) ?? 0) + 1); return hits.get(k)!; } });
});
const answers = async (phone: string, n: number) => {
  const out = [];
  for (let i = 0; i < n; i++) { const r = await call(phone); out.push([r.status, r.headers.get('retry-after'), await r.json()]); }
  return out;
};

describe('rider request-otp', () => {
  it('rider: code sent, 200', async () => {
    db.user.findUnique.mockResolvedValue({ role: 'RIDER' });
    const r = await call('+919876500001');
    expect(r.status).toBe(200);
    expect(sendOtp).toHaveBeenCalled();
  });
  it('unknown phone and non-rider: identical 200 { ok: true }, nothing sent', async () => {
    for (const [i, u] of [null, { role: 'CUSTOMER' }, { role: 'ADMIN' }].entries()) {
      db.user.findUnique.mockResolvedValue(u);
      const r = await call(`+91987650000${i + 2}`);
      expect(r.status).toBe(200);
      expect(await r.json()).toEqual({ ok: true });
    }
    expect(sendOtp).not.toHaveBeenCalled();
  });
  it('asks sendOtp for RIDER test accounts and passes the on-screen code through', async () => {
    db.user.findUnique.mockResolvedValue({ role: 'RIDER', deletedAt: null });
    sendOtp.mockResolvedValueOnce({ ok: true, devCode: '123456', testAccount: true } as any);
    const r = await call('+918500947947');
    expect(sendOtp).toHaveBeenCalledWith(expect.objectContaining({ phone: '+918500947947', testAccountRoles: ['RIDER'] }));
    expect(await r.json()).toEqual({ ok: true, devCode: '123456', testAccount: true });
  });
  it('a deleted rider (e.g. a removed test rider) gets the same 200 and nothing is sent', async () => {
    db.user.findUnique.mockResolvedValue({ role: 'RIDER', deletedAt: new Date() });
    const r = await call('+918500947947');
    expect(await r.json()).toEqual({ ok: true });
    expect(sendOtp).not.toHaveBeenCalled();
  });
  it('asking again too soon answers the same for a rider and a stranger, however the number is typed', async () => {
    db.user.findUnique.mockResolvedValue({ role: 'RIDER' });
    const rider = [...await answers('+919999900001', 2), ...await answers('99999 00001', 1)];
    db.user.findUnique.mockResolvedValue(null);
    const stranger = [...await answers('+919999900002', 2), ...await answers('99999 00002', 1)];
    expect(rider).toEqual(stranger);
    expect(rider.map((a) => a[0])).toEqual([200, 429, 429]);
    expect(sendOtp).toHaveBeenCalledTimes(1);
  });
  it('no SMS provider: the same error for every number', async () => {
    configured.on = false;
    db.user.findUnique.mockResolvedValue({ role: 'RIDER' });
    const rider = await answers('+919999900001', 1);
    db.user.findUnique.mockResolvedValue(null);
    expect(await answers('+919999900002', 1)).toEqual(rider);
    expect(rider[0][0]).toBe(502);
  });
});
