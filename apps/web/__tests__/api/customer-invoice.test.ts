import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ session: null as any, order: null as any, pdf: vi.fn() }));
vi.mock('@/server/auth', () => ({ auth: async () => h.session }));
vi.mock('@/server/db', () => ({ prisma: { order: { findUnique: async () => h.order } } }));
vi.mock('@/server/exports', () => ({ invoicePdf: h.pdf }));

import { GET } from '@/app/api/orders/[id]/invoice/route';

const get = () => GET(new Request('http://x/') as never, { params: Promise.resolve({ id: 'o1' }) });

beforeEach(() => {
  vi.clearAllMocks();
  h.session = { user: { id: 'u1', role: 'CUSTOMER' } };
  h.order = { code: 'C1', customerId: 'u1' };
  h.pdf.mockResolvedValue(Buffer.from('%PDF-test'));
});

describe('customer bill', () => {
  it('the owner downloads the PDF', async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(await res.text()).toBe('%PDF-test');
    expect(h.pdf).toHaveBeenCalledWith('o1');
  });

  it('an order that was never paid has no bill', async () => {
    h.pdf.mockResolvedValue(null);
    expect((await get()).status).toBe(409);
  });

  it("another customer's order, or a missing one, is 404; signed out is 401; no bill is made", async () => {
    h.order.customerId = 'u2';
    expect((await get()).status).toBe(404);
    h.order = null;
    expect((await get()).status).toBe(404);
    h.session = null;
    expect((await get()).status).toBe(401);
    expect(h.pdf).not.toHaveBeenCalled();
  });
});
