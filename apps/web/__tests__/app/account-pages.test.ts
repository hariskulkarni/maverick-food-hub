/** Sign-in links, the bonus history and the "Most ordered here" cards of the customer account. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ host: 'flavrly.in' }));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ host: h.host }) }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => { throw new Error(`redirect ${to}`); },
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock('next-auth/react', () => ({ signIn: vi.fn(), signOut: vi.fn() }));
vi.mock('@/server/db', () => ({ prisma: { restaurant: { count: async () => 0, findMany: async () => [] } } }));
vi.mock('@/app/(customer)/cart-context', () => ({ useCart: () => ({ add: vi.fn() }) }));

import LoginPage from '@/app/(customer)/login/page';
import { MeClient, type MeClientProps } from '@/app/(customer)/r/[slug]/me/me-client';
import { SignupBonusClient } from '@/app/(customer)/profile/signup-bonus/signup-bonus-client';

const open = async (q: Record<string, string>) => {
  try {
    return ((await LoginPage({ searchParams: Promise.resolve(q) })) as { props: { initialRole: string } }).props.initialRole;
  } catch (e) {
    return (e as Error).message;
  }
};

describe('/login', () => {
  beforeEach(() => { h.host = 'flavrly.in'; });
  it('sends staff links on the customer site to the staff site', async () => {
    expect(await open({ mode: 'admin', next: '/admin' })).toBe('redirect https://portal.flavrly.in/login?role=staff&next=%2Fadmin');
    expect(await open({ role: 'staff' })).toBe('redirect https://portal.flavrly.in/login?role=staff');
    expect(await open({ role: 'super', next: 'https://evil.example' })).toBe('redirect https://portal.flavrly.in/login?role=super');
  });
  it('keeps customers on the customer form', async () => {
    expect(await open({ next: '/cart' })).toBe('customer');
    expect(await open({ role: 'customer', mode: 'admin' })).toBe('customer');
  });
  it('opens the staff form on the staff site and on a single host', async () => {
    h.host = 'portal.flavrly.in';
    expect(await open({})).toBe('staff');
    h.host = 'localhost:3000';
    expect(await open({ mode: 'admin' })).toBe('staff');
  });
});

it('bonus history: a hold takes money, a return gives it back, a delivery moves nothing', () => {
  const row = (kind: string, delta: number) => ({ id: kind, kind, delta, note: null, createdAt: '2026-12-01T10:00:00Z', order: null });
  const html = renderToStaticMarkup(createElement(SignupBonusClient, {
    view: { hasGrant: true, totalAmount: 100, perOrderCap: 50, usedAmount: 0, pendingAmount: 0, remainingBalance: 100, remainingOrders: 2, expiresAt: null, revokedAt: null, revokedReason: null, splitCount: 2 },
    ledger: [row('APPLY', 50), row('COMMIT', 50), row('RESTORE', -50)],
  }));
  expect([...html.matchAll(/tabular-nums shrink-0 [^>]*>([−+])/g)].map((m) => m[1])).toEqual(['−', '+']);
});

it('my account: no Add for a dish that is sold out or has sizes, and a credit shows as a credit', () => {
  const dish = (name: string, more: object) => ({ id: name, name, price: 100, imageUrl: null, isVeg: true, branchId: 'b', timesOrdered: 1, from: false, notServed: null, hasChoices: false, ...more });
  const html = renderToStaticMarkup(createElement(MeClient, {
    restaurant: { id: 'r', slug: 'r', name: 'R', logoUrl: null, coverImageUrl: null, tagline: null },
    user: { id: 'u', name: 'Asha', phone: null, email: null, avatarUrl: null },
    wallet: { balance: 0, currency: 'INR' },
    walletTxns: [{ id: 't', type: 'ADJUSTMENT', amount: 100, note: null, createdAt: '2026-12-01T10:00:00Z', orderId: null }],
    loyalty: { pointsBalance: 0, lifetimeEarn: 0, lifetimeRedeem: 0 },
    addresses: [], recentOrders: [], ordersFromHereCount: 0, activeCoupons: [],
    mostOrdered: [dish('Plain', {}), dish('Gone', { notServed: 'Sold out' }), dish('Sized', { hasChoices: true })],
  } satisfies MeClientProps));
  expect(html.match(/<\/svg> Add<\/button>/g)).toHaveLength(1);
  expect(html).toContain('Sold out');
  expect(html).toMatch(/href="\/r\/r"[^>]*>See menu/);
  expect(html).toContain('+₹100');
});
