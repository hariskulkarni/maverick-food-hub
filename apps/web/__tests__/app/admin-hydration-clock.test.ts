/** React error #418: the first draw in the browser must equal the server's, though the clock has moved on. */
import { afterEach, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
import { PauseControl } from '@/app/admin/orders/pause-control';

afterEach(() => { vi.useRealTimers(); });

it('"min left" is the same on the server and in the first browser draw', () => {
  const renderedAt = Date.parse('2026-01-01T10:00:00Z');
  const el = createElement(PauseControl, { branchId: 'b', renderedAt, initial: { paused: true, until: '2026-01-01T10:15:00Z' } });
  vi.useFakeTimers({ now: renderedAt });
  const server = renderToString(el);
  vi.setSystemTime(renderedAt + 61_000);
  expect(renderToString(el)).toBe(server);
  expect(server).toContain('15');
});
