/** What the Novaryq screens share. Every call names the restaurant; the server honours that for super admins only. */
import type { IconName } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import type { Tone } from '@/lib/theme';

export const NOVARYQ = '/api/admin/integrations/novaryq';
export const SWITCH_OFF = 'The Novaryq switch of Flavrly is off. You can look, but nothing can be changed and nothing is sent.';
export const HEALTH: Record<string, { label: string; tone: Tone; icon: IconName }> = {
  healthy: { label: 'Works well', tone: 'success', icon: 'checkmark-circle' }, degraded: { label: 'Needs a look', tone: 'warning', icon: 'warning' }, failing: { label: 'Failing', tone: 'danger', icon: 'alert-circle' },
  off: { label: 'Off', tone: 'neutral', icon: 'pause-circle' }, not_connected: { label: 'Not connected', tone: 'neutral', icon: 'ellipse-outline' },
};
export const SYNC: Record<string, { label: string; tone: Tone }> = {
  FAILED: { label: 'Failed', tone: 'warning' }, DEAD: { label: 'Gave up', tone: 'danger' }, PENDING: { label: 'Waiting', tone: 'info' }, SENT: { label: 'Sent', tone: 'success' },
  CANCEL_PENDING: { label: 'Cancelling', tone: 'info' }, CANCELLED: { label: 'Cancelled', tone: 'neutral' }, COMPLETE_PENDING: { label: 'Finishing', tone: 'info' }, COMPLETED: { label: 'Finished', tone: 'success' },
};
export interface Overview {
  flagEnabled: boolean; status: string; summary: { baseUrl?: string; clientId?: string; secret?: string; webhookSecret?: string } | null; enabled: boolean;
  lastTestedAt: string | null; lastError: string | null; health: string; webhookUrl: string; webhookEvents: string[]; lastWebhook: { at: string; event: string } | null;
  branches: { id: string; name: string; isActive: boolean; location: { novaryqLocationId: string; currency: string } | null }[];
  counts: Record<string, number>; restaurantUrl: string | null; restaurantUrlAccepted: boolean; menuMaster: boolean; allowPriceOverride: boolean; linkedItems: number; manageUrl: string | null;
}
interface Said { ok?: boolean; error?: string; detail?: string; itemCount?: number; linked?: number }

export const at = (id: string, path = '') => `${NOVARYQ}${path}${path.includes('?') ? '&' : '?'}restaurantId=${encodeURIComponent(id)}`;
/** Some answers say "no" with code 200. */
export async function send(id: string, path: string, method: 'POST' | 'PUT' | 'DELETE', json?: unknown): Promise<Said> {
  const r = await api<Said>(at(id, path), { method, json, timeoutMs: 60_000 });
  if (r?.ok === false) throw new ApiError(422, r.error ?? 'Novaryq said no.');
  return r ?? {};
}
