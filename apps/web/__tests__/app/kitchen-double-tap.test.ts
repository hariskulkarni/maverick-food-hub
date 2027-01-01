/** Kitchen board: a double tap sends one request, and "rider notified" is said only when there is a rider. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { hooks, mount } from '../helpers/mini-render';

vi.mock('react', async (load) => ({ ...(await load<object>()), ...hooks }));
const h = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock('sonner', () => ({ toast: h.toast }));
vi.mock('@/hooks/use-sse', () => ({ useSSE: vi.fn() }));
vi.mock('@/hooks/use-staff-session', () => { const f = vi.fn(); return { useStaffSession: () => f }; });
vi.mock('@/hooks/use-kitchen-sound', () => ({ useKitchenSound: () => ({ enabled: false, blocked: false }) }));
vi.mock('@/hooks/use-auto-print', () => ({ useAutoPrint: () => ({ saved: [], mode: 'off' }) }));
vi.mock('@/hooks/use-printers', () => ({ usePrinters: () => [] }));
import { KitchenBoard } from '@/app/kitchen/kitchen-board';

const order = (status: string, fulfillmentType: string) => ({ id: 'o1', code: 'A1', branchId: 'b1', status, fulfillmentType, placedAt: '2026-01-01T10:00:00Z', items: [], customer: {} });
let answer: (r: Response) => void;
const fetchMock = vi.fn((_url: string, init?: RequestInit) => (init?.method === 'POST' ? new Promise<Response>((ok) => { answer = ok; }) : Promise.resolve(new Response(null, { status: 503 }))));
const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST').length;

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), matchMedia: () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }) });
  vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn(), visibilityState: 'visible', documentElement: { classList: { toggle: vi.fn(), remove: vi.fn() } } });
  vi.stubGlobal('navigator', {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('double tap on Accept sends one request', async () => {
  const board = mount(KitchenBoard, { branchId: 'b1', initialSettings: {}, initial: [order('RECEIVED', 'PICKUP')], renderedAt: 0 });
  const accept = () => board.one((p) => !!p.onClick && board.textOf(p) === 'Accept order');
  accept().onClick();
  expect(accept().disabled).toBe(true);
  accept().onClick();
  expect(posts()).toBe(1);
  answer(Response.json({ status: 'ACCEPTED' }));
  await vi.advanceTimersByTimeAsync(0);
  expect(h.toast.error).not.toHaveBeenCalled();
  expect(board.one((p) => !!p.onClick && board.textOf(p) === 'Start preparing').disabled).toBe(false);
});

it.each([['PICKUP', 'Food ready'], ['DELIVERY', 'Food ready — rider notified']])('%s: says "%s"', async (type, text) => {
  const board = mount(KitchenBoard, { branchId: 'b1', initialSettings: {}, initial: [order('PREPARING', type)], renderedAt: 0 });
  board.one((p) => !!p.onClick && board.textOf(p).trim() === 'Food ready').onClick();
  answer(Response.json({}));
  await vi.advanceTimersByTimeAsync(0);
  expect(h.toast.success).toHaveBeenCalledWith(text);
});
