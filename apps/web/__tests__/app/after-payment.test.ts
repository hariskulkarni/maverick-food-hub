/** After placing an order the customer finds the order again: the remembered order, the bar on the shop pages, the code. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { hooks, mount } from '../helpers/mini-render';

vi.mock('react', async (load) => ({ ...(await load<object>()), ...hooks }));
const h = vi.hoisted(() => ({
  router: { refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }, path: '/', cart: { lines: [] as unknown[], clear: vi.fn(), hydrated: true },
}));
vi.mock('next/navigation', () => ({ useRouter: () => h.router, usePathname: () => h.path }));
vi.mock('@/hooks/use-sse', () => ({ useSSE: () => {} }));
vi.mock('@/app/(customer)/cart-context', async (load) => ({ ...(await load<object>()), useCart: () => h.cart }));
import { CheckoutForm } from '@/app/(customer)/checkout/checkout-form';
import { OrderTrackerClient } from '@/app/(customer)/orders/[id]/tracker-client';
import { RunningOrderBar, showsRunningOrder } from '@/components/storefront/running-order-bar';
import { forgetPlacedOrder, placedOrderHref, rememberPlacedOrder } from '@/lib/placed-order';

let hidden = false;
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  hidden = false;
  h.cart = { lines: [], clear: vi.fn(), hydrated: true };
  const kept = new Map<string, string>();
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
  vi.stubGlobal('window', { location: { pathname: '/checkout' }, addEventListener: vi.fn(), removeEventListener: vi.fn(), sessionStorage: storage, localStorage: storage });
  vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn(), get hidden() { return hidden; }, get visibilityState() { return hidden ? 'hidden' : 'visible'; } });
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({})));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const STATUS = '/checkout/payment-status?orderId=o1';
const fulfillment = { restaurantSlug: 'r', branchName: 'B', branchAddress: 'A', scheduledOrdersEnabled: false, selfPickupEnabled: false, dineInEnabled: false, reservationDiscountPct: 0 };
const checkout = () => mount(CheckoutForm, { branchId: 'b1', customerId: 'c1', addresses: [], walletBalance: 0, loyaltyPoints: 0, fulfillment });

it('remembers the placed order for its customer only, for half an hour, until a new cart is started', () => {
  rememberPlacedOrder('c1', STATUS);
  expect(placedOrderHref('c1')).toBe(STATUS);
  expect(placedOrderHref('c2')).toBeNull();
  vi.advanceTimersByTime(31 * 60_000);
  expect(placedOrderHref('c1')).toBeNull();
  rememberPlacedOrder('c1', STATUS);
  forgetPlacedOrder();
  expect(placedOrderHref('c1')).toBeNull();
});

it('works without storage', () => {
  vi.stubGlobal('window', { get sessionStorage() { throw new Error('blocked'); } });
  expect(() => { rememberPlacedOrder('c1', STATUS); forgetPlacedOrder(); }).not.toThrow();
  expect(placedOrderHref('c1')).toBeNull();
});

it('checkout loaded again with an empty cart goes to the order just placed, not to the menu', () => {
  rememberPlacedOrder('c1', STATUS);
  expect(checkout().text()).not.toContain('Your cart is empty');
  expect(h.router.replace).toHaveBeenCalledWith(STATUS);
});

it('checkout with an empty cart and no order, or the order of somebody else, leads nowhere by itself', () => {
  rememberPlacedOrder('c2', STATUS);
  const page = checkout();
  expect(page.text()).toContain('Your cart is empty');
  expect(page.all((p) => p.href === '/orders')).toHaveLength(1);
  expect(h.router.replace).not.toHaveBeenCalled();
});

it('a placed order is remembered, replaces checkout in the history, and survives a step back by the payment window', async () => {
  h.cart = { lines: [{ id: 'd1', refId: 'd1', kind: 'item', name: 'Dal', unitPrice: 100, quantity: 1, branchId: 'b1' }], clear: vi.fn(), hydrated: true };
  vi.mocked(fetch).mockImplementation(async (url) => Response.json(url === '/api/orders' ? { orderId: 'o1' } : { subtotal: 100, discountAmount: 0, taxAmount: 0, packagingFee: 0, deliveryFee: 0, total: 100 }));
  const page = mount(CheckoutForm, { branchId: 'b1', customerId: 'c1', addresses: [{ id: 'a1', line1: 'x', city: 'y', isDefault: true }], walletBalance: 0, loyaltyPoints: 0, fulfillment });
  await vi.advanceTimersByTimeAsync(1000);
  const button = page.all((p) => typeof p.onClick === 'function' && /^Place order/.test(page.textOf(p)))[0]!;
  await button.props.onClick();
  await vi.advanceTimersByTimeAsync(0);
  expect(placedOrderHref('c1')).toBe('/orders/o1');
  expect(h.router.replace.mock.calls).toEqual([['/orders/o1']]);
  expect(h.router.push).not.toHaveBeenCalled();
  const back = vi.mocked(window.addEventListener).mock.calls.find(([name]) => name === 'popstate')![1] as () => void;
  back();
  await vi.advanceTimersByTimeAsync(0);
  expect(h.router.replace).toHaveBeenCalledTimes(2);
  // Somebody who went on to another page is left alone.
  window.location.pathname = '/cart';
  back();
  await vi.advanceTimersByTimeAsync(0);
  expect(h.router.replace).toHaveBeenCalledTimes(2);
});

it('the bar stands on the shop pages only', () => {
  for (const p of ['/', '/restaurants', '/r/biryani', '/cart', '/menu']) expect(showsRunningOrder(p), p).toBe(true);
  for (const p of ['/checkout', '/checkout/payment-status', '/orders', '/orders/o1', '/track', '/r/biryani/staff', '/r/biryani/login', '/login', '/admin', '/rider']) expect(showsRunningOrder(p), p).toBe(false);
});

const running = { id: 'o1', status: 'PREPARING', fulfillmentType: 'DELIVERY', restaurantName: 'Test Kitchen', needsCode: false, more: false };
async function bar(order: object | null) {
  vi.mocked(fetch).mockImplementation(async () => Response.json({ order }));
  const b = mount(RunningOrderBar, {});
  await vi.advanceTimersByTimeAsync(0);
  b.text(); // draws what was loaded
  return b;
}

it('the bar names the restaurant and the status and leads to the order', async () => {
  const b = await bar(running);
  expect(b.text()).toContain('Test Kitchen');
  expect(b.text()).toContain('Preparing');
  expect(b.text()).toContain('Track order');
  expect(b.one((p) => p.href === '/orders/o1')).toBeTruthy();
  expect(b.all((p) => p.href === '/orders')).toHaveLength(0);
  expect((await bar({ ...running, more: true })).all((p) => p.href === '/orders')).toHaveLength(1);
  expect((await bar({ ...running, status: 'PAYMENT_PENDING' })).text()).toMatch(/Awaiting Payment.*Pay now/);
  expect((await bar({ ...running, status: 'RIDER_REACHED_CUSTOMER', needsCode: true })).text()).toMatch(/needs the delivery code.*See the code/);
  expect((await bar(null)).text()).toBe('');
});

it('the bar asks again only while an order runs and the page is seen', async () => {
  await bar(null);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(fetch).toHaveBeenCalledTimes(1);
  await bar(running);
  const before = vi.mocked(fetch).mock.calls.length;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(vi.mocked(fetch).mock.calls.length).toBe(before + 2);
  hidden = true;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(vi.mocked(fetch).mock.calls.length).toBe(before + 2);
});

const order = { id: 'o1', code: 'A1', status: 'RECEIVED', fulfillmentType: 'DELIVERY', paymentMethod: 'RAZORPAY', placedAt: '2026-01-01T10:00:00Z', items: [], payments: [], statusEvents: [], total: 10, subtotal: 10, taxAmount: 0, deliveryFee: 0, deliveryOtp: '4821', pickupCode: null };
/** The named blocks of the order page from top to bottom. */
function blocks(o: object) {
  const page = mount(OrderTrackerClient, { order: { ...order, ...o } });
  return page.all((p, type) => type === 'header' || ['DeliveryOtpCard', 'PickupCodeCard', 'Stepper'].includes((type as { name?: string })?.name ?? '') || p.children === 'Items')
    .map((e) => (typeof e.type === 'string' ? (e.type === 'header' ? 'header' : 'dishes') : (e.type as { name: string }).name));
}

it('the hand-over code stands above the dishes, and first once it is needed', () => {
  for (const status of ['RECEIVED', 'PREPARING', 'READY', 'RIDER_ASSIGNED']) expect(blocks({ status }), status).toEqual(['header', 'Stepper', 'DeliveryOtpCard', 'dishes']);
  for (const status of ['PICKED_UP', 'OUT_FOR_DELIVERY', 'RIDER_REACHED_CUSTOMER', 'CUSTOMER_UNREACHABLE']) expect(blocks({ status }), status).toEqual(['header', 'DeliveryOtpCard', 'Stepper', 'dishes']);
  const pickup = { fulfillmentType: 'PICKUP', deliveryOtp: null, pickupCode: '1234' };
  expect(blocks({ ...pickup, status: 'PREPARING' })).toEqual(['header', 'Stepper', 'PickupCodeCard', 'dishes']);
  expect(blocks({ ...pickup, status: 'READY' })).toEqual(['header', 'PickupCodeCard', 'Stepper', 'dishes']);
});

it('no code before the payment, after the hand-over or on a closed order', () => {
  for (const o of [{ status: 'PAYMENT_PENDING' }, { status: 'DELIVERED' }, { status: 'DELIVERY_FAILED' }, { status: 'CANCELLED_BY_ADMIN' }, { status: 'OUT_FOR_DELIVERY', deliveryOtpVerified: true }])
    expect(blocks(o)).not.toContain('DeliveryOtpCard');
});

it('an open order page loads a running order again without a live event, so the code appears once it is paid', () => {
  const props: { order: object } = { order: { ...order, status: 'PAYMENT_PENDING', deliveryOtp: null } };
  const page = mount(OrderTrackerClient, props);
  const code = () => page.all((_p, type) => (type as { name?: string })?.name === 'DeliveryOtpCard').length;
  // What the server sends after the payment, when the page asks.
  h.router.refresh.mockImplementation(() => { props.order = order; });
  expect(code()).toBe(0);
  vi.advanceTimersByTime(30_000);
  expect(h.router.refresh).toHaveBeenCalledTimes(1);
  expect(code()).toBe(1);
  h.router.refresh.mockReset();
  mount(OrderTrackerClient, { order: { ...order, status: 'DELIVERED' } });
  h.router.refresh.mockClear();
  vi.clearAllTimers();
  mount(OrderTrackerClient, { order: { ...order, status: 'DELIVERED' } });
  vi.advanceTimersByTime(120_000);
  expect(h.router.refresh).not.toHaveBeenCalled();
});
