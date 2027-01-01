/** Staff pushes for bookings, unreachable customers, support requests and money problems. None may break or hold up its request. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ webPush: vi.fn(), email: vi.fn(), ops: vi.fn(), create: vi.fn(), confirm: vi.fn(), deposit: 0, user: null as any }));
vi.mock('@/server/push/webpush', () => ({ sendWebPush: h.webPush }));
vi.mock('@/server/log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/server/notifications', () => ({ notify: { email: h.email, sms: vi.fn() } }));
vi.mock('@/server/alerts', () => ({ recipientsForRestaurant: async () => ['ops@example.test'], checkAndStamp: async () => ({ skipped: false }), phoneRecipientsForRestaurant: async () => [] }));
vi.mock('@/server/payments/razorpay-creds', () => ({ resolveRazorpayForPayment: vi.fn() }));
vi.mock('@/server/payments', () => ({ paymentProvider: vi.fn(), resolveGatewayKey: async () => null }));
vi.mock('@/server/http/rate-limit', () => ({ rateLimit: async () => ({ ok: true }) }));
vi.mock('@/server/auth', () => ({ auth: async () => ({ user: h.user }) }));
vi.mock('@/server/rider-auth', () => ({ auth: async () => ({ user: h.user }) }));
vi.mock('@/server/tenancy', () => ({ userCanAccessRestaurant: async () => false }));
vi.mock('@/server/customer-phone', () => ({ phoneGateResponse: () => null }));
vi.mock('@/server/reservations', () => ({ createReservation: async () => ({ id: 'res1', code: 'RSV-1', depositAmount: h.deposit }), confirmReservation: h.confirm, attachDepositOrder: vi.fn() }));
vi.mock('@/app/api/r/[slug]/reservations/_helpers', () => ({
  resolveBranchForSlug: async () => ({ branchId: 'b1', restaurantId: 'r1', dineInEnabled: true, reservationDeposit: h.deposit }), serializeReservation: () => ({ id: 'res1' }),
}));
const ticket = { id: 't1', subject: 's', category: 'OTHER', status: 'OPEN', createdAt: new Date(), updatedAt: new Date(), _count: { messages: 1 } };
vi.mock('@/server/db', () => ({
  prisma: {
    user: { findMany: h.ops },
    notificationLog: { create: async () => ({}) },
    branchUser: { findMany: async () => [] },
    branch: { findUnique: async () => ({ restaurant: { id: 'r1', ownerUserId: 'owner', members: [{ userId: 'cook' }] }, members: [{ userId: 'cook' }] }) },
    order: { findUniqueOrThrow: async () => ({ code: 'FL-1', branchId: 'b1', branch: { name: 'Main', restaurantId: 'r1' } }) },
    reservation: {
      findUniqueOrThrow: async () => ({ code: 'RSV-1', partySize: 4, reservedAt: new Date('2027-01-02T14:15:00Z'), branchId: 'b1', customerNotes: 'private note', branch: { name: 'Main', restaurantId: 'r1' } }),
    },
    riderProfile: { findUnique: async () => ({ id: 'rp1' }) },
    supportTicket: { create: h.create },
    riderSupportTicket: { create: h.create },
  },
}));

import { POST as reserve } from '@/app/api/r/[slug]/reservations/route';
import { POST as riderSupport } from '@/app/api/rider/support/route';
import { POST as contact } from '@/app/api/support/contact/route';
import { POST as tickets } from '@/app/api/support/tickets/route';
import { pushCustomerUnreachableToStaff } from '@/server/push/staff-orders';
import { alertOperators } from '@/server/razorpay/shared';

const req = (body: unknown) => new Request('http://x/', { method: 'POST', body: JSON.stringify(body) }) as any;
const sent = () => h.webPush.mock.calls.map(([to, p]) => [to, p.url]);

beforeEach(() => {
  vi.clearAllMocks();
  h.deposit = 0;
  h.user = { id: 'u1', role: 'CUSTOMER', name: 'Private Name' };
  h.webPush.mockReset().mockResolvedValue({ sent: 1 });
  h.ops.mockReset().mockResolvedValue([{ id: 'ops1' }, { id: 'ops2' }]);
  h.create.mockReset().mockResolvedValue(ticket);
  h.email.mockReset().mockResolvedValue({ ok: false });
});

const SECRET = 'private message text';
const support: [string, () => Promise<Response>, string, string][] = [
  ['contact form', () => contact(req({ name: 'Private Name', email: 'private@example.test', topic: 'order', message: SECRET })), 'CUSTOMER', '/platform/support'],
  ['support ticket', () => tickets(req({ type: 'OTHER', message: SECRET })), 'CUSTOMER', '/platform/support'],
  ['rider support', () => riderSupport(req({ subject: SECRET, message: SECRET })), 'RIDER', '/platform/rider-support'],
];

describe.each(support)('%s', (_name, send, role, url) => {
  beforeEach(() => { h.user.role = role; });
  it('tells platform staff, without anything the person wrote', async () => {
    expect((await send()).ok).toBe(true);
    await vi.waitFor(() => expect(sent()).toEqual([['ops1', url], ['ops2', url]]));
    expect(JSON.stringify(h.webPush.mock.calls)).not.toMatch(/private/i);
  });
  it('answers even when the push fails or never ends', async () => {
    h.ops.mockRejectedValue(new Error('db busy'));
    expect((await send()).ok).toBe(true);
    h.ops.mockResolvedValue([{ id: 'ops1' }]);
    h.webPush.mockReturnValue(new Promise(() => {}));
    expect((await send()).ok).toBe(true);
  });
});

describe('table booking', () => {
  const book = (body = {}) => reserve(req({ tableId: 't1', partySize: 4, reservedAt: '2027-01-02T14:15:00Z', ...body }), { params: Promise.resolve({ slug: 's' }) });
  it('tells the restaurant once it is confirmed', async () => {
    expect((await book()).status).toBe(201);
    await vi.waitFor(() => expect(sent()).toEqual([['owner', '/admin/reservations'], ['cook', '/admin/reservations']]));
    expect(h.webPush.mock.calls[0]![1].body).toMatch(/^Main: table for 4, 2 Jan 2027, 7:45\spm\.$/);
    expect(JSON.stringify(h.webPush.mock.calls)).not.toMatch(/private/i);
  });
  it('a booking that could not be confirmed tells nobody', async () => {
    h.confirm.mockRejectedValueOnce(new Error('cancelled meanwhile'));
    expect((await book()).status).toBe(409);
    await new Promise((r) => setTimeout(r, 0));
    expect(h.webPush).not.toHaveBeenCalled();
  });
  it('is answered while the push still hangs', async () => {
    h.webPush.mockReturnValue(new Promise(() => {}));
    expect((await book()).status).toBe(201);
  });
});

describe('customer not reachable', () => {
  it('tells platform staff and the restaurant', async () => {
    await pushCustomerUnreachableToStaff('o1');
    expect(sent().sort()).toEqual([['cook', '/admin/orders'], ['ops1', '/platform/live-ops'], ['ops2', '/platform/live-ops'], ['owner', '/admin/orders']]);
  });
  it('never throws', async () => {
    h.webPush.mockRejectedValue(new Error('boom'));
    h.ops.mockRejectedValue(new Error('db busy'));
    await expect(pushCustomerUnreachableToStaff('o1')).resolves.toBeUndefined();
  });
});

describe('money problems', () => {
  const problem = { ownerId: null, kind: 'refund.failed', entityId: 'o1', subject: 'Refund failed for order FL-1', body: 'Reason: details for the email only' };
  it('reach platform staff by push when email does not work', async () => {
    expect(await alertOperators({ ...problem, waitForPush: true })).toBe(true);
    expect(sent()).toEqual([['ops1', '/platform/orders'], ['ops2', '/platform/orders']]);
    expect(h.webPush.mock.calls[0]![1].body).toBe('Refund failed for order FL-1');
  });
  it('count as not delivered when neither arrives', async () => {
    h.webPush.mockResolvedValue({ sent: 0 });
    expect(await alertOperators({ ...problem, waitForPush: true })).toBe(false);
  });
  it('hold nobody up when the push service hangs', async () => {
    h.webPush.mockReturnValue(new Promise(() => {}));
    expect(await alertOperators(problem)).toBe(false);
    h.email.mockResolvedValue({ ok: true });
    expect(await alertOperators({ ...problem, waitForPush: true })).toBe(true);
  });
});
