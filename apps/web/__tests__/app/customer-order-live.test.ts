/** The customer's order page while it stays open, and My orders after feedback. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { hooks, mount } from '../helpers/mini-render';

vi.mock('react', async (load) => ({ ...(await load<object>()), ...hooks }));
const h = vi.hoisted(() => ({ router: { refresh: vi.fn(), push: vi.fn() }, live: null as null | ((e: unknown) => void) }));
vi.mock('next/navigation', () => ({ useRouter: () => h.router }));
vi.mock('@/hooks/use-sse', () => ({ useSSE: (_channel: string, o: { onMessage: (e: unknown) => void }) => { h.live = o.onMessage; } }));
import { OrderTrackerClient } from '@/app/(customer)/orders/[id]/tracker-client';
import { FeedbackDialog } from '@/app/(customer)/orders/feedback-dialog';
import { OrdersClient } from '@/app/(customer)/orders/orders-client';

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn(), visibilityState: 'visible', hidden: false });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.includes('/eta/') ? { etaMin: 9, source: 'RIDER_GPS', routeSource: 'road' } : {})));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const order = { id: 'o1', code: 'A1', status: 'OUT_FOR_DELIVERY', fulfillmentType: 'DELIVERY', paymentMethod: 'COD', placedAt: '2026-01-01T10:00:00Z', items: [], payments: [], statusEvents: [], total: 10, subtotal: 10, taxAmount: 0, deliveryFee: 0 };

it('loads the rider when one is assigned, and on every new status', () => {
  mount(OrderTrackerClient, { order: { ...order, status: 'READY' } });
  h.live!({ kind: 'assigned' });
  h.live!({ kind: 'status', status: 'PICKED_UP', at: '2026-01-01T10:20:00Z' });
  expect(h.router.refresh).toHaveBeenCalledTimes(2);
  h.live!({ kind: 'location', lat: 1, lng: 1 });
  expect(h.router.refresh).toHaveBeenCalledTimes(2);
});

it('the arrival time goes away once the rider is at the door', async () => {
  const page = mount(OrderTrackerClient, { order });
  await vi.advanceTimersByTimeAsync(0);
  expect(page.text()).toContain('Arriving in');
  for (const status of ['RIDER_REACHED_CUSTOMER', 'CUSTOMER_UNREACHABLE']) {
    h.live!({ kind: 'status', status, at: '2026-01-01T10:30:00Z' });
    expect(page.text()).not.toContain('Arriving in');
  }
});

it('My orders names the restaurant and reloads the rows after feedback', () => {
  const page = mount(OrdersClient, { orders: [{ ...order, restaurantName: 'Test Kitchen', status: 'DELIVERED', payment: 'Cash', deliveredAt: new Date().toISOString(), feedback: null }] });
  expect(page.text()).toContain('Test Kitchen');
  page.one((_p, type) => (type as { name?: string })?.name === 'FeedbackCTA').onClick();
  page.one((_p, type) => type === FeedbackDialog).onSaved();
  expect(h.router.refresh).toHaveBeenCalledTimes(1);
});
