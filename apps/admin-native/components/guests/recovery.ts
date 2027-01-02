import type { Tone } from '@/lib/theme';

export type RecoveryStatus = 'OPEN' | 'CONTACTED' | 'RESOLVED';
export interface RecoveryTicket {
  id: string; status: RecoveryStatus; rating: number; comment: string | null; notes: string | null; goodwillNote: string | null; goodwillAt: string | null; assigneeUserId: string | null; createdAt: string;
  customer: { name: string | null; phone: string | null };
  order: null | { id: string; code: string; fulfillmentType: string; placedAt: string; deliveredAt: string | null; estimatedDeliveryAt: string | null; minutesLate: number | null; riderName: string | null; items: { name: string; quantity: number }[]; issueTags: string[] };
}
export interface Recovery { tickets: RecoveryTicket[]; staff: { id: string; name: string }[] }
export const RECOVERY: Record<RecoveryStatus, { text: string; tone: Tone }> = { OPEN: { text: 'Open', tone: 'danger' }, CONTACTED: { text: 'Contacted', tone: 'warning' }, RESOLVED: { text: 'Resolved', tone: 'success' } };
