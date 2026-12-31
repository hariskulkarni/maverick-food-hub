/** Shapes shared by the Razorpay API routes and their screens. Money is integer paise; dates are ISO strings. */
export type RzpMode = 'test' | 'live';

export type RzpBlockerCode =
  | 'NOT_CONNECTED'
  | 'KEYS_FAILED'
  | 'TEST_KEYS_IN_PRODUCTION'
  | 'LIVE_KEYS_IN_DEMO'
  | 'WEBHOOK_SECRET_MISSING'
  | 'PHONEPE_ACTIVE'
  | 'PAYMENTS_PAUSED';

export interface RzpBlocker {
  code: RzpBlockerCode;
  /** Plain-language sentence for the screen. */
  message: string;
}

export interface RzpSetupStatus {
  connection: 'CONNECTED' | 'DISCONNECTED' | 'FAILED';
  /** Restaurant whose keys are used; differs from the viewed one when inherited. Null when none. */
  owner: { id: string; name: string } | null;
  inherited: boolean;
  /** Which gateway a new checkout would use right now. */
  activeGateway: 'RAZORPAY' | 'PHONEPE' | null;
  /** The demo site runs whole orders on test keys and refuses live ones. */
  site: 'live' | 'demo';
  mode: RzpMode | null;
  keyIdMasked: string | null;
  webhookUrl: string | null;
  webhookSecretSet: boolean;
  webhookEvents: string[];
  lastWebhookAt: string | null;
  lastError: string | null;
  /** True only when a customer can pay through Razorpay now. */
  acceptingPayments: boolean;
  /** Why not; empty when acceptingPayments. */
  blockers: RzpBlocker[];
  openPayments: number;
}

/** Filters behind the attention cards, accepted by the lists in place of a status. */
export type RzpPaymentFilter = 'EXTRA' | 'WRONG_AMOUNT' | 'CASH_TOO';
export type RzpRefundFilter = 'OWED';

export interface RzpPaymentRow {
  id: string;
  orderId: string;
  orderCode: string | null;
  restaurantName: string;
  status: 'PENDING' | 'AUTHORIZED' | 'CAPTURED' | 'FAILED' | 'REFUNDED';
  /** Paid twice or paid after cancellation: money that must go back. */
  extra: boolean;
  amountPaise: number;
  feePaise: number | null;
  refundedPaise: number;
  gatewayPaymentId: string | null;
  settlementUtr: string | null;
  error: string | null;
  createdAt: string;
}

export interface RzpRefundRow {
  id: string;
  orderId: string;
  orderCode: string | null;
  restaurantName: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  amountPaise: number;
  gatewayRefundId: string | null;
  /** Bank reference the customer can quote. */
  arn: string | null;
  error: string | null;
  /** A failed refund of a late or extra payment that a super admin can send again. */
  canRetry: boolean;
  createdAt: string;
}

export interface RzpDisputeRow {
  id: string;
  orderId: string | null;
  orderCode: string | null;
  restaurantName: string;
  amountPaise: number;
  phase: string;
  status: string;
  reasonCode: string | null;
  respondBy: string | null;
}

export interface RzpSettlementRow {
  id: string;
  restaurantName: string;
  amountPaise: number;
  feesPaise: number;
  taxPaise: number;
  status: string;
  utr: string | null;
  createdAt: string;
}

export interface RzpPage<T> {
  rows: T[];
  nextCursor: string | null;
}

export interface RzpAttention {
  openDisputes: number;
  nextDisputeDeadline: string | null;
  failedRefunds: number;
  extraCaptures: number;
  /** Razorpay took money that does not match the order, so it was not accepted. */
  amountMismatches: number;
  /** Cash orders whose rider took cash while the customer also paid online: one of the two is due back. */
  paidCashToo: number;
  deadLetteredEvents: number;
}

/** One Test Mode payment. Never connected to an order. */
export interface RzpTestPayment {
  id: string;
  kind: 'CHECKOUT' | 'LINK';
  status: 'OPEN' | 'AUTHORIZED' | 'PAID' | 'FAILED';
  amountPaise: number;
  refundedPaise: number;
  refundStatus: 'PENDING' | 'COMPLETED' | 'FAILED' | null;
  gatewayPaymentId: string | null;
  linkUrl: string | null;
  createdAt: string;
}

export interface RzpTestStatus {
  keyIdMasked: string | null;
  webhookUrl: string;
  webhookEvents: string[];
  checks: { id: 'keys' | 'payment' | 'webhook' | 'refund' | 'refundWebhook' | 'link'; ok: boolean }[];
  payments: RzpTestPayment[];
}
