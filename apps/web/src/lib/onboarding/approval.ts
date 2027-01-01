/**
 * Customers see a restaurant only while its status is ACTIVE. Approval alone does not open a new one: it stays
 * PENDING with `approvedAt` set until Go live is pressed, so every customer page keeps its one ACTIVE check.
 */
type Row = { status: string; approvedAt: Date | string | null };

/** Approved by Flavrly, but Go live has not been pressed yet. */
export const waitingToGoLive = (r: Row): boolean => r.status === 'PENDING' && !!r.approvedAt;

/** Flavrly has not approved it (or said no): its staff have no admin powers yet. */
export const notApproved = (r: Row): boolean => r.status === 'REJECTED' || (r.status === 'PENDING' && !r.approvedAt);
