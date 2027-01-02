/** Names and filters of the support pages of the platform. Pure. */
export const TICKET_STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const TICKET_TYPES = ['ORDER_DELAY', 'WRONG_ITEM', 'MISSING_ITEM', 'PAYMENT_ISSUE', 'REFUND_REQUEST', 'RIDER_ISSUE', 'FOOD_QUALITY', 'DELIVERY_NOT_RECEIVED', 'OTHER'] as const;
export const RIDER_STATUSES = ['OPEN', 'IN_PROGRESS', 'WAITING_ON_RIDER', 'RESOLVED', 'CLOSED'] as const;
export type RiderStatus = (typeof RIDER_STATUSES)[number];
export const TONE = { OPEN: 'danger', IN_PROGRESS: 'warning', WAITING_ON_RIDER: 'info', RESOLVED: 'success', CLOSED: 'neutral' } as const;

/** Equal to DELETION_TICKET_SUBJECT of the website (a test checks it). */
export const DELETION_SUBJECT = 'Delete my rider account and documents';

export interface Ticket { id: string; orderId: string | null; orderCode: string | null; type: string; status: TicketStatus; priority: Priority; message: string; assignedTo: string | null; resolution: string | null; createdAt: string }
export interface Tickets { tickets: Ticket[]; stats: Record<TicketStatus, number> }

export function filterTickets(all: Ticket[], f: { status: string; priority: string; type: string; text: string }): Ticket[] {
  const q = f.text.trim().toLowerCase();
  return all.filter((t) => (f.status === 'ALL' || t.status === f.status) && (f.priority === 'ALL' || t.priority === f.priority) && (f.type === 'ALL' || t.type === f.type)
    && (!q || [t.message, t.resolution, t.id, t.orderCode].some((x) => x?.toLowerCase().includes(q))));
}

// Equal to lib/bug-report of the website (a test checks it).
export const BUG_STATUS_LABEL = { NEW: 'New', IN_PROGRESS: 'In progress', FIXED: 'Fixed', CLOSED: 'Closed' } as const;
export type BugStatus = keyof typeof BUG_STATUS_LABEL;
export const BUG_AREA_LABEL = { customer: 'Customer site', restaurant: 'Restaurant admin', kitchen: 'Kitchen', platform: 'Platform', 'rider-web': 'Rider website', 'rider-app': 'Rider app' } as const;
export type BugArea = keyof typeof BUG_AREA_LABEL;
export const ROLE_LABEL: Record<string, string> = { SUPER_ADMIN: 'Super Admin', ADMIN_ASSIST: 'Admin Assist', DEVELOPER: 'Developer', QA: 'QA', GUEST: 'Guest', ADMIN: 'Restaurant Admin', KITCHEN: 'Kitchen', CUSTOMER: 'Customer', RIDER: 'Rider' };
export const roleName = (r: string | null) => (r ? ROLE_LABEL[r] ?? r : 'Not signed in');
export const BUG_TONE = { NEW: 'danger', IN_PROGRESS: 'warning', FIXED: 'success', CLOSED: 'neutral' } as const;
export interface BugRow { id: string; status: BugStatus; area: BugArea; role: string | null; path: string; message: string; fingerprint: string; hasPicture: boolean; release: string | null; createdAt: string; alike: number }
