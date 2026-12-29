import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  prisma: {
    riderProfile: { findUnique: vi.fn() },
    restaurantUser: { findFirst: vi.fn() },
    order: { findFirst: vi.fn() },
    supportTicket: { create: vi.fn() }
  },
  auth: vi.fn(),
  canAccess: vi.fn()
}));
vi.mock('@/server/db', () => ({ prisma: h.prisma }));
vi.mock('@/server/auth', () => ({ auth: h.auth }));
vi.mock('@/server/tenancy', () => ({ userCanAccessRestaurant: h.canAccess }));
vi.mock('@/server/http/rate-limit', () => ({ rateLimit: async () => ({ ok: true }) }));

import { POST } from '@/app/api/support/tickets/route';
import { buildIssueTicket, submitIssue } from '@/lib/help-issue';

beforeEach(() => {
  vi.resetAllMocks();
  h.auth.mockResolvedValue({ user: { id: 'u1', role: 'CUSTOMER' } });
  h.prisma.order.findFirst.mockResolvedValue({ id: 'o1', customerId: 'u1', branch: { restaurantId: 'r1' }, assignment: { riderId: 'rider1' } });
  h.prisma.supportTicket.create.mockImplementation(async ({ data }: any) => ({ id: 't1', ...data }));
});

describe('buildIssueTicket', () => {
  it('maps category + description + order link to the ticket payload', () => {
    expect(buildIssueTicket({ category: 'WRONG_ITEM', description: ' Got a burger instead ', orderId: 'o1' })).toEqual({
      type: 'WRONG_ITEM',
      message: 'Got a burger instead',
      orderId: 'o1'
    });
  });
  it('omits blank order link', () => {
    expect(buildIssueTicket({ category: 'OTHER', description: 'help me', orderId: '  ' })).not.toHaveProperty('orderId');
  });
});

describe('submitIssue', () => {
  it('POSTs to the existing support tickets endpoint', async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ticket: { id: 't1' } }) });
    const r = await submitIssue({ category: 'PAYMENT_ISSUE', description: 'charged twice' }, f as never);
    expect(f).toHaveBeenCalledWith('/api/support/tickets', expect.objectContaining({ method: 'POST' }));
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({ type: 'PAYMENT_ISSUE', message: 'charged twice' });
    expect(r).toEqual({ ok: true, ticketId: 't1' });
  });
  it('reports failure', async () => {
    const f = vi.fn().mockResolvedValue({ ok: false, status: 401 });
    expect(await submitIssue({ category: 'OTHER', description: 'abc' }, f as never)).toEqual({ ok: false });
  });
});

describe('issue submission creates a ticket', () => {
  it('persists a customer-linked SupportTicket tied to the order', async () => {
    const body = JSON.stringify(buildIssueTicket({ category: 'MISSING_ITEM', description: 'no fries', orderId: 'o1' }));
    const res = await POST(new Request('http://x/api', { method: 'POST', body }) as never);
    expect(res.status).toBe(200);
    expect(h.prisma.supportTicket.create).toHaveBeenCalledWith({
      data: { orderId: 'o1', type: 'MISSING_ITEM', message: 'no fries', customerId: 'u1', riderId: undefined, restaurantId: 'r1' },
      select: { id: true, status: true, createdAt: true }
    });
  });

  const send = (body: object) => POST(new Request('http://x/api', { method: 'POST', body: JSON.stringify(body) }) as never);
  const saved = () => h.prisma.supportTicket.create.mock.calls[0][0].data;
  it('an order that is not theirs is never linked, and support sees what was typed', async () => {
    h.auth.mockResolvedValue({ user: { id: 'someone-else', role: 'CUSTOMER' } });
    expect((await send({ type: 'REFUND_REQUEST', message: 'refund me', orderId: 'o1' })).status).toBe(200);
    expect(saved()).toMatchObject({ orderId: undefined, restaurantId: undefined, customerId: 'someone-else' });
    expect(saved().message).toContain('o1');
  });
  it('a rider links only an order assigned to them', async () => {
    h.auth.mockResolvedValue({ user: { id: 'ru', role: 'RIDER' } });
    h.prisma.riderProfile.findUnique.mockResolvedValueOnce({ id: 'rider2' }).mockResolvedValueOnce({ id: 'rider1' });
    await send({ type: 'OTHER', message: 'help', orderId: 'o1' });
    expect(saved().orderId).toBeUndefined();
    await send({ type: 'OTHER', message: 'help', orderId: 'o1' });
    expect(h.prisma.supportTicket.create.mock.calls[1][0].data.orderId).toBe('o1');
  });
  it('restaurant staff link only orders of a restaurant they can open', async () => {
    h.auth.mockResolvedValue({ user: { id: 'a1', role: 'ADMIN' } });
    h.prisma.restaurantUser.findFirst.mockResolvedValue({ restaurantId: 'r9' });
    h.canAccess.mockResolvedValueOnce(false);
    await send({ type: 'OTHER', message: 'help', orderId: 'o1' });
    expect(saved()).toMatchObject({ orderId: undefined, restaurantId: 'r9' });
  });
  it('a malformed ticket is a 400, not a crash', async () => {
    expect((await send({ type: 'NOPE', message: 'x' })).status).toBe(400);
  });
  it('rejects unauthenticated', async () => {
    h.auth.mockResolvedValue(null);
    const res = await POST(new Request('http://x/api', { method: 'POST', body: '{}' }) as never);
    expect(res.status).toBe(401);
    expect(h.prisma.supportTicket.create).not.toHaveBeenCalled();
  });
});
