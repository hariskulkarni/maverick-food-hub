/**
 * H6 — NotificationLog must not persist a live OTP code (body + meta.otpCode
 * redacted for otp-template sends; non-OTP bodies stored verbatim).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

let logged: any = null;

vi.mock('@/server/db', () => ({ prisma: { notificationLog: { create: async ({ data }: any) => { logged = data; return {}; } } } }));
vi.mock('@/server/log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/server/integrations', () => ({ getConfig: async () => null, getConfigInherited: async () => null }));

import { notify } from '@/server/notifications';

beforeEach(() => { logged = null; });

describe('H6: OTP redaction in NotificationLog', () => {
  it('redacts the code from body and strips meta.otpCode for otp templates', async () => {
    await notify.sms({ to: '+9199', body: 'Your verification code is 123456. It expires in 5 minutes.', template: 'otp.login', meta: { otpCode: '123456' } });
    expect(logged.body).not.toContain('123456');
    expect(logged.body).toContain('••••');
    expect(logged.meta?.otpCode).toBeUndefined();
  });

  it('records which restaurant a message was sent for, and null for platform messages', async () => {
    await notify.sms({ to: '+9199', body: 'x', template: 'order.ofd', restaurantId: 'r1' });
    expect(logged.restaurantId).toBe('r1');
    await notify.sms({ to: '+9199', body: 'x', template: 'order.ofd' });
    expect(logged.restaurantId).toBeNull();
  });

  it('keeps the doorstep code and the review link from the restaurant that can read the journal', async () => {
    await notify.sms({ to: '+9199', body: 'Order ORD-1234 is near. Your delivery code is 4821. Share only with the rider.', template: 'delivery.otp' });
    expect(logged.body).toBe('Order ORD-1234 is near. Your delivery code is ••••. Share only with the rider.');
    await notify.sms({ to: '+9199', body: 'Rate us: https://x.test/rv/abc_DEF-123 Stop: https://x.test/rv/abc_DEF-123/stop', template: 'review.request' });
    expect(logged.body).toBe('Rate us: https://x.test/rv/[redacted] Stop: https://x.test/rv/[redacted]/stop');
  });

  it('stores a non-OTP body verbatim', async () => {
    await notify.sms({ to: '+9199', body: 'Your order ORD-1 is out for delivery.', template: 'order.ofd' });
    expect(logged.body).toBe('Your order ORD-1 is out for delivery.');
  });
});
