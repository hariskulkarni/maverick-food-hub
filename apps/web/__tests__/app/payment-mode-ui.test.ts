/** Payment test mode on screen and paper: the switch asks for the typed word, the notice follows the mode, papers say TEST ORDER. */
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hooks, mount } from '../helpers/mini-render';

const h = vi.hoisted(() => ({ path: '/', refresh: vi.fn() }));
vi.mock('react', async (load) => ({ ...(await load<object>()), ...hooks }));
vi.mock('next/navigation', () => ({ usePathname: () => h.path, useRouter: () => h }));
import { PaymentModeView } from '@/app/platform/payment-gateways/payment-mode-card';
import { TestBadge, TestModeNotice } from '@/components/test-mode';
import { renderBillHtml } from '@/lib/bill-ticket';
import { kitchenSettingsOf } from '@/lib/kitchen-settings';
import { renderKotHtml } from '@/lib/kot-ticket';
import { testTicketHtml } from '@/lib/test-ticket';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const row = (name: string, liveReady: boolean, testReady: boolean) => ({ id: name, name, liveReady, testReady, openLive: 1, openTest: 0 });

describe('the switch', () => {
  it.each([['live', 'test', 'TEST', 'cannot order for real', 'NoTest'], ['test', 'live', 'LIVE', 'pay real money', 'NoLive']] as const)(
    'from %s to %s needs the word %s', (mode, next, word, warning, missing) => {
      const onChange = vi.fn();
      const view = mount(PaymentModeView, { state: { mode, restaurants: [row('NoLive', false, true), row('NoTest', true, false)] }, demo: false, busy: false, onChange, onTestKeys: vi.fn() });
      const label = next === 'test' ? 'Switch to test mode' : 'Go live';
      view.one((p) => !!p.onClick && view.textOf(p).trim() === label).onClick();
      const form = () => view.one((p) => !!p.onSubmit);
      expect(view.textOf(form())).toContain(warning);
      expect(view.textOf(form())).toContain(missing);
      const submit = () => form().onSubmit({ preventDefault() {} });
      for (const wrong of ['', mode]) {
        view.one((p) => p.id === 'payment-mode-word').onChange({ target: { value: wrong } });
        submit();
      }
      expect(onChange).not.toHaveBeenCalled();
      view.one((p) => p.id === 'payment-mode-word').onChange({ target: { value: word.toLowerCase() } });
      submit();
      expect(onChange).toHaveBeenCalledExactlyOnceWith(next);
    });
});

describe('the notice', () => {
  const look = async (on: boolean, answer: () => Promise<Response>) => {
    vi.useFakeTimers();
    h.refresh.mockClear();
    vi.stubGlobal('fetch', vi.fn(answer));
    vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: vi.fn(), removeEventListener: vi.fn() });
    mount(TestModeNotice, { on });
    await vi.advanceTimersByTimeAsync(60_000);
    return h.refresh.mock.calls.length;
  };
  it('loads the page again within a minute of a switch, and only then', async () => {
    expect(await look(false, async () => Response.json({ test: true }))).toBe(1);
    expect(await look(true, async () => Response.json({ test: false }))).toBe(1);
    expect(await look(true, async () => Response.json({ test: true }))).toBe(0);
    expect(await look(true, async () => new Response(null, { status: 500 }))).toBe(0);
    expect(await look(true, async () => { throw new TypeError('offline'); })).toBe(0);
  });
});

it('marks test orders only', () => {
  const badge = (code: string) => renderToStaticMarkup(TestBadge({ code }));
  expect(badge('TEST-AB12CD')).toContain('Test');
  expect(badge('ORD-TEST12')).toBe('');
});

it.each(['58', '80', 'A4'] as const)('papers of %s say TEST ORDER for a test order only', (paper) => {
  const order = { placedAt: new Date(0), restaurantName: 'R', branchName: 'B', items: [] };
  const kot = (code: string, status = 'ACCEPTED') => renderKotHtml({ ...order, code, status, fulfillmentType: 'PICKUP' }, { ...kitchenSettingsOf(null).ticket, paper });
  const bill = (code: string) => renderBillHtml({ ...order, code, title: 'Bill', seller: [], lines: [], total: 0, service: 'Pickup', customer: 'A', payment: 'Cash' }, paper, 1, false);
  for (const html of [kot('TEST-1'), bill('TEST-1')]) expect(html).toContain('>TEST ORDER</div>');
  expect(kot('TEST-1', 'CANCELLED')).toMatch(/TEST ORDER[\s\S]*CANCELLED/);
  for (const html of [kot('ORD-1'), bill('ORD-1'), testTicketHtml({ name: 'P', paper: '80' }, false)]) expect(html).not.toContain('TEST ORDER');
});
