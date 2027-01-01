/** Admin: new rider messages and an active SOS show up without a reload. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { hooks, mount } from '../helpers/mini-render';

vi.mock('react', async (load) => ({ ...(await load<object>()), ...hooks }));
import { AdminMessagesClient } from '@/app/admin/messages/messages-client';
import { RiderSafetyClient } from '@/app/admin/safety/rider-safety-client';
import { SosBanner } from '@/app/admin/sos-banner';

const fetchMock = vi.fn();
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('fetch', fetchMock); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const sos = { id: 's1', rider: { name: 'Test Rider', phone: null }, status: 'ACTIVE', lat: null, lng: null, note: null, triggeredAt: '2026-01-01T10:00:00Z', resolvedAt: null };

it('a first message of a rider appears in the list', async () => {
  const page = mount(AdminMessagesClient, { restaurantName: 'Test Kitchen', initialConversations: [], initialRiders: [] });
  fetchMock.mockImplementation(async () => Response.json({ conversations: [{ id: 'c1', riderId: 'r1', rider: { name: 'Test Rider' }, lastMessage: { sender: 'RIDER', body: 'Gate is closed' }, lastMessageAt: '2026-01-01T10:00:00Z', unreadCount: 1 }] }));
  expect(page.text()).not.toContain('Gate is closed');
  await vi.advanceTimersByTimeAsync(15_000);
  expect(page.text()).toContain('Gate is closed');
});

it('an SOS appears on the safety page and, on every page, in the red bar', async () => {
  fetchMock.mockImplementation(async () => Response.json({ sosAlerts: [], incidents: [] }));
  const safety = mount(RiderSafetyClient, { initialSos: [], initialIncidents: [], riderCount: 1 });
  const bar = mount(SosBanner, {});
  await vi.advanceTimersByTimeAsync(1_000);
  expect(bar.text()).toBe('');
  fetchMock.mockImplementation(async () => Response.json({ sosAlerts: [sos], incidents: [] }));
  await vi.advanceTimersByTimeAsync(20_000);
  expect(bar.text()).toContain('active SOS');
  expect(safety.text()).toContain('SOS — Test Rider');
});
