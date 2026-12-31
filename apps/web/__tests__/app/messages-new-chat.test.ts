/** Messages: New opens an empty chat; the rider gets nothing until Send is pressed. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { hooks, mount } from '../helpers/mini-render';

vi.mock('react', async (load) => ({ ...(await load<object>()), ...hooks }));

import { AdminMessagesClient } from '@/app/admin/messages/messages-client';
import { PlatformMessagesClient } from '@/app/platform/messages/messages-client';

const rider = { id: 'r1', name: 'Test Rider', phone: null, avatarUrl: null, isOnline: true, dedicated: true };
const conversation = { id: 'c1', riderId: 'r1', rider, messages: [], lastMessage: null, lastMessageAt: '2026-12-31T10:00:00Z', unreadCount: 0 };
const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ conversation }));

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('fetch', fetchMock); fetchMock.mockClear(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it.each([['admin', AdminMessagesClient], ['platform', PlatformMessagesClient]] as const)('%s: New sends nothing, Send sends once', async (area, Client) => {
  const page = mount(Client, { restaurantName: 'Test Kitchen', initialConversations: [], initialRiders: [rider] });
  const click = (label: string) => page.one((p) => !!p.onClick && page.textOf(p).includes(label)).onClick();
  click('New');
  click('Test Rider');
  await vi.advanceTimersByTimeAsync(10_000);
  expect(page.text()).toContain('Nothing is sent until you press Send');
  expect(fetchMock).not.toHaveBeenCalled();

  page.one((p) => !!p.onKeyDown).onChange({ target: { value: ' Where are you? ' } });
  page.text(); // re-render, so Send sees the text
  await page.one((p) => p['aria-label'] === 'Send').onClick();
  page.text();
  const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST').map(([url, init]) => [url, JSON.parse(init!.body as string)]);
  expect(posts()).toEqual([[`/api/${area}/messages`, { riderId: 'r1', body: 'Where are you?' }]]);

  // The chat is now a normal conversation: the next message is a reply in it.
  await vi.advanceTimersByTimeAsync(0);
  page.one((p) => !!p.onKeyDown).onChange({ target: { value: 'Thanks' } });
  page.text();
  await page.one((p) => p['aria-label'] === 'Send').onClick();
  expect(posts()[1]![0]).toBe(`/api/${area}/messages/c1`);
});
