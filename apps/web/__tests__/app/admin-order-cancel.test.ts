/** Restaurant orders board: an accepted order is cancelled only with a reason; a paused second branch stays visible. */
import { expect, it, vi } from 'vitest';
import { hooks, mount } from '../helpers/mini-render';

vi.mock('react', async (load) => ({ ...(await load<object>()), ...hooks }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const h = vi.hoisted(() => ({ paused: new Set<string>() }));
vi.mock('@/server/auth', () => ({ auth: async () => null }));
vi.mock('@/server/db', () => ({ prisma: { branch: { findMany: async () => ['b1', 'b2'].map((id) => ({ id, name: `Branch ${id}`, isActive: !h.paused.has(id), hours: [] })) } } }));
vi.mock('@/server/tenancy', () => ({
  requireTenantAdmin: async () => ({}),
  accessibleOrderScope: async () => ({ branchIds: ['b1', 'b2'], primaryBranchId: 'b2', activeRestaurantId: 'r1', labelByBranchId: {}, multi: false, restaurants: [], groupChannel: 'g' }),
}));
vi.mock('@/server/staff-orders', async (load) => ({ ...(await load<object>()), loadAdminBoardOrders: async () => [] }));
vi.mock('@/server/dispatch/prep', () => ({ withPrepSuggestion: async (o: unknown) => o }));
vi.mock('@/server/branch-pause', () => ({ isPaused: async (id: string) => ({ paused: h.paused.has(id), indefinite: true }) }));
vi.mock('@/server/branch-status', () => ({ branchState: async (b: { id: string }) => (h.paused.has(b.id) ? { state: 'paused', label: 'Paused' } : { state: 'open', label: 'Open' }) }));

import { CancelOrderDialog } from '@/app/admin/orders/cancel-order-dialog';
import { OrdersBoard } from '@/app/admin/orders/orders-board';
import AdminOrdersPage from '@/app/admin/orders/page';
import { PauseControl } from '@/app/admin/orders/pause-control';

it('asks for a reason first, also the written one', () => {
  const cancel = vi.fn();
  const d = mount(CancelOrderDialog, { code: 'A1', onClose: vi.fn(), onCancelOrder: cancel });
  const button = () => d.one((p) => !!p.onClick && d.textOf(p) === 'Cancel order');
  const choose = (value: string) => d.one((p, type) => type === 'select').onChange({ target: { value } });
  expect(button().disabled).toBe(true);
  choose('An item is sold out');
  expect(button().disabled).toBe(false);
  button().onClick();
  choose('Other');
  expect(button().disabled).toBe(true);
  d.one((p, type) => type === 'textarea').onChange({ target: { value: ' No gas ' } });
  button().onClick();
  expect(cancel.mock.calls).toEqual([['An item is sold out'], ['No gas']]);
});

it('the board offers Cancel until a rider has the ready order, and shows the customer note', () => {
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn(), visibilityState: 'visible' });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 503 })));
  vi.stubGlobal('EventSource', class { close() {} });
  vi.useFakeTimers();
  const offers = (status: string, rider?: string) => {
    const order = { id: 'o1', code: 'A1', branchId: 'b1', status, fulfillmentType: 'DELIVERY', total: 10, placedAt: '2026-01-01T10:00:00Z', customer: { name: 'Test' }, customerNotes: 'No nuts please', items: [], payments: [], assignment: rider ? { status: rider } : null };
    const board = mount(OrdersBoard, { branchId: 'b1', initial: [order], renderedAt: 0 });
    expect(board.text()).toContain('No nuts please');
    return board.all((p) => !!p.onClick && board.textOf(p).trim() === 'Cancel order').length;
  };
  expect([offers('ACCEPTED'), offers('PREPARING'), offers('PREPARING', 'ACCEPTED'), offers('READY'), offers('READY', 'ACCEPTED')]).toEqual([1, 1, 1, 1, 0]);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('the orders page has one named pause control per branch, each with its own state', async () => {
  h.paused.add('b1');
  const page = (await AdminOrdersPage({ searchParams: Promise.resolve({}) })) as { props: { children: unknown[] } };
  const controls = page.props.children.flat().filter((c): c is { type: unknown; props: any } => (c as { type?: unknown })?.type === PauseControl);
  expect(controls.map((c) => [c.props.branchId, c.props.branchName, c.props.initial.paused])).toEqual([['b1', 'Branch b1', true], ['b2', 'Branch b2', false]]);
});
