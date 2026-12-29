/** Columns the platform support and signup-bonus screens show. Used by their pages and API routes, so neither sends a whole row. */
export const SUPPORT_TICKET_FIELDS = {
  id: true, orderId: true, type: true, status: true, priority: true, message: true, assignedTo: true, resolution: true, createdAt: true
} as const;

export const SIGNUP_BONUS_CONFIG_FIELDS = {
  isActive: true, totalAmount: true, splitCount: true, perOrderCap: true, minOrderValue: true,
  phoneCheckEnabled: true, ipCheckEnabled: true, deviceCheckEnabled: true, validityDays: true
} as const;

export const SIGNUP_BONUS_GRANT_FIELDS = {
  id: true, totalAmount: true, usedAmount: true, remainingOrders: true, expiresAt: true, revokedAt: true, createdAt: true,
  user: { select: { name: true, phone: true, email: true } }
} as const;
