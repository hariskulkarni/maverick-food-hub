/**
 * API client for the Flavrly rider app.
 *
 * Talks to the web backend's /api/rider/* endpoints. The Bearer token is held
 * in a module-level variable (set by lib/auth.ts on sign-in / app launch) and
 * attached automatically to every request — so screens never deal with auth
 * headers directly.
 *
 * API_BASE points at the same hosted Next.js backend that serves flavrly.in
 * (the `/api/rider/*` routes live in that one web app on the VPS — there is no
 * separate rider server). We use the HTTPS domain rather than the raw VPS IP so
 * requests survive the http→https redirect nginx applies once SSL is on, and so
 * the cert (issued for flavrly.in) actually validates.
 */

import type { DeviceContext } from './device-context';
import { logRequest } from './bug-log';
import { CODE_LENGTH } from './code-in';
import { filePart } from './file-part';
import type { AppLang } from './i18n';
import { sessionOver } from './session-over';

/**
 * EAS build profiles set EXPO_PUBLIC_API_BASE (e.g. demo-preview →
 * https://demo.flavrly.in) so demo APKs never talk to production. Expo inlines
 * EXPO_PUBLIC_* at bundle time; production falls back to flavrly.in.
 */
export const API_BASE = (process.env.EXPO_PUBLIC_API_BASE || 'https://flavrly.in').replace(/\/+$/, '');

let authToken: string | null = null;

let screenSentAt = 0;
/** When an open screen last got a position to the server (ms). The background task keeps its own time. */
export const lastScreenSentAt = () => screenSentAt;

/** Called by lib/auth.ts whenever the token changes (sign-in, restore, sign-out). */
export function setAuthToken(token: string | null) {
  authToken = token;
}

export class ApiError extends Error {
  status: number;
  body: unknown;
  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Skip the Authorization header (used by the login endpoints). */
  noAuth?: boolean;
}

/** A stalled connection must end: without a limit the phone waits for ever. */
const WAIT_MS = 20_000;
const UPLOAD_WAIT_MS = 90_000;

let onSessionEnded: () => void = () => {};
/** lib/auth.ts signs out here when the server no longer knows this session. */
export function setSessionEndedHandler(handler: () => void) {
  onSessionEnded = handler;
}

/**
 * Status 0 means "no answer", not "it failed": the server may have done the
 * work. After an action that matters, ask for the state again before telling
 * the rider anything.
 */
async function send<T>(path: string, init: { method: string; headers?: Record<string, string>; body?: string | FormData; noAuth?: boolean }, waitMs: number): Promise<T> {
  const token = init.noAuth ? null : authToken;
  const headers: Record<string, string> = { ...init.headers };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  let res: Response;
  let text: string;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), waitMs);
  try {
    res = await fetch(`${API_BASE}${path}`, { method: init.method, headers, body: init.body, signal: stop.signal });
    text = await res.text();
  } catch {
    // Network-level failure (no connectivity, server unreachable, no answer in time).
    logRequest(init.method, path, 0);
    throw new ApiError('Network error — check your connection.', 0, null);
  } finally {
    clearTimeout(timer);
  }

  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }

  if (!res.ok) {
    logRequest(init.method, path, res.status, res.headers.get('x-request-id'));
    if (token && sessionOver(res.status, body)) {
      // Not for an old call that answers after the next rider has signed in.
      if (token === authToken) onSessionEnded();
      throw new ApiError('Your session has ended. Please sign in again.', 401, body);
    }
    let msg: string;
    const looksLikeHtml =
      typeof body === 'string' && /^\s*<(?:!doctype|html)/i.test(body);
    const errField = body && typeof body === 'object' ? (body as any).error : undefined;
    const msgField = body && typeof body === 'object' ? (body as any).message : undefined;
    if (typeof errField === 'string' && /^[a-z0-9_-]+$/.test(errField) && typeof msgField === 'string' && msgField) {
      // Machine code (e.g. 'kyc_incomplete', 'session_expired') + human copy.
      msg = msgField;
    } else if (typeof errField === 'string') {
      msg = errField;
    } else if (res.status >= 500 || res.status === 0 || looksLikeHtml) {
      // A 5xx, or an HTML error page (e.g. nginx 502/503/504 while the API is
      // down or restarting). Never surface raw markup or a bare status code to
      // the rider — give them a calm, actionable message instead.
      msg = "Flavrly servers are briefly unavailable. Please try again in a moment.";
    } else if (typeof body === 'string' && body.trim() && body.trim().length <= 200) {
      // Some routes (e.g. pool claim) return a short plain-text reason, not JSON.
      msg = body.trim();
    } else {
      msg = `Request failed (${res.status})`;
    }
    throw new ApiError(msg, res.status, body);
  }

  return body as T;
}

function request<T = unknown>(path: string, opts: RequestOptions = {}): Promise<T> {
  return send<T>(
    path,
    {
      method: opts.method ?? 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      noAuth: opts.noAuth,
    },
    WAIT_MS
  );
}

/** Multipart upload. No Content-Type header: fetch sets the boundary itself. */
export function upload<T>(path: string, form: FormData): Promise<T> {
  return send<T>(path, { method: 'POST', body: form }, UPLOAD_WAIT_MS);
}

/**
 * Authenticated request helper for the feature-bundle API modules
 * (`lib/api-payments.ts`, `lib/api-safety.ts`, `lib/api-dispatch.ts`,
 * `lib/api-growth.ts`). Behaves exactly like the internal `request`: the Bearer
 * token is attached automatically, JSON is parsed in/out, and a failed response
 * throws `ApiError`. Keeping this one shared entry point means feature modules
 * never need to re-implement auth-header plumbing.
 */
export function apiRequest<T = unknown>(path: string, opts?: RequestOptions): Promise<T> {
  return request<T>(path, opts);
}

/** Current Bearer token (for modules that build their own fetch, e.g. uploads). */
export function getAuthToken(): string | null {
  return authToken;
}

// ─── Typed response shapes ───────────────────────────────────────────────────

export interface Rider {
  id: string;
  name: string | null;
  phone: string | null;
}

export interface RequestOtpResponse {
  ok: true;
  /**
   * Present when the backend has OTP_DEBUG_LOG=true (demo / pre-SMS), or for a
   * pre-launch TEST rider account (then `testAccount` is true; no SMS is sent).
   */
  devCode?: string;
  testAccount?: boolean;
}

export interface VerifyOtpResponse {
  token: string;
  rider: Rider;
  /** ISO expiry of the token (older servers omit it). */
  expiresAt?: string;
}

export interface RefreshTokenResponse {
  token: string;
  expiresAt: string;
}

export interface RiderMe {
  online: boolean;
  lastSeenAt: string | null;
  /** FLEET riders work the platform-wide pool; DEDICATED belong to one restaurant. */
  riderType: 'FLEET' | 'DEDICATED';
  /** The restaurant a DEDICATED rider belongs to — null for FLEET riders. */
  dedicatedRestaurant: { id: string; name: string } | null;
  /** Profile photo — relative to API_BASE for local storage, absolute for S3, or null. */
  avatarUrl: string | null;
  /** 2: the server knows the phone settings in `device`. Older servers do not say. */
  deviceFields?: number;
  /** A restaurant asks this fleet rider to ride only for it. ordersToOwnRiders false: its orders go to fleet riders only. */
  dedicatedAskedBy?: { id: string; name: string; ordersToOwnRiders: boolean } | null;
  /** Staff paused this rider: no orders, but pay, support and deletion still work. */
  paused?: { reason: string | null; since: string };
  /** The rider agreement of today. Absent on older servers. */
  agreement?: { version: string; accepted: boolean };
}

/** Where an application to ride stands. No account is needed to ask, only the phone. */
export interface ApplicationStatus {
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  reviewedAt: string | null;
  rejectedReason: string | null;
}

/** GET /api/rider/consent: the agreement in every language of the app. */
export interface RiderAgreement {
  version: string;
  text: Record<
    'en' | 'te',
    { title: string; intro: string; sections: { title: string; points: string[] }[]; accept: string }
  >;
  accepted: boolean;
  acceptedAt: string | null;
}

/** What POST /api/rider/online returns — the updated rider profile row. */
export interface RiderProfileRow {
  id: string;
  isOnline: boolean;
  currentLoad: number;
  rating: number;
  totalDeliveries: number;
}

export type AssignmentStatus =
  | 'PENDING'
  | 'ACCEPTED'
  | 'PICKED_UP'
  | 'DELIVERED'
  | 'REJECTED'
  | 'CANCELLED';

/** The order attached to an assignment — only the fields the app reads. */
export interface AssignmentOrder {
  id: string;
  code: string;
  status: string;
  total: string; // Prisma Decimal → JSON string
  currency: string;
  customerNotes: string | null;
  /**
   * How the customer chose to pay. 'COD' means the rider is expected to collect
   * at the door — and can offer digital collection instead (see
   * `payments.startDigitalCollection`). 'PHONEPE' / 'RAZORPAY' / 'WALLET' are
   * already settled online; the rider collects nothing.
   */
  paymentMethod: 'COD' | 'PHONEPE' | 'RAZORPAY' | 'WALLET';
  /** Nothing to collect: paid online, at checkout or later at the door. */
  paidOnline: boolean;
  deliveryOtp: string | null; // customer's hand-over code, checked by /deliver
  placedAt: string;
  items: { id: string; quantity: number }[];
  /**
   * The customer's real number is never sent to the app. `maskedPhone` is a
   * display hint only ("+91 ******12"); calls go through `api.callCustomer`
   * (masked via Flavrly's calling provider).
   */
  customer: { id: string; name: string | null; maskedPhone: string | null } | null;
  address: {
    line1: string;
    line2: string | null;
    city: string;
    latitude: number | null;
    longitude: number | null;
    landmark?: string | null;
    floor?: string | null;
    instructions?: string | null;
  } | null;
  branch: {
    id: string;
    name: string;
    latitude: number | null;
    longitude: number | null;
    line1: string;
    city: string;
    /** The SOURCE restaurant this branch belongs to — where the rider collects. */
    restaurantId: string | null;
    restaurantName: string | null;
  } | null;
}

export interface Assignment {
  id: string;
  orderId: string;
  status: AssignmentStatus;
  earningsAmt: string; // Prisma Decimal → JSON string
  baseEarningsAmt: string;
  tipAmt: string;
  assignedAt: string;
  acceptedAt: string | null;
  pickedUpAt: string | null;
  notes: string | null; // carries [reached-restaurant ...] / [reached-customer ...] markers
  order: AssignmentOrder;
}

/** A claimable order from the shared pool — GET /api/rider/pool. */
export interface PoolOrder {
  orderId: string;
  code: string;
  restaurant: string;
  branch: string;
  /** Pickup branch street address ("line1, city"), if known. */
  branchAddress: string | null;
  branchLoc: { lat: number; lng: number } | null;
  delivery: { line: string; lat: number | null; lng: number | null } | null;
  itemSummary: string; // "2× Margherita, 1× Garlic Bread"
  total: number;
  payout: number; // what the rider earns if they claim
  distanceKm: number;
  readyAt: string | null;
  /**
   * Just-in-time dispatch: false while the kitchen is still cooking (the rider
   * should head to the restaurant). Absent on older servers → treat as ready.
   */
  foodReady?: boolean;
}

/** POST /api/rider/pool/[id]/claim — the freshly created assignment row. */
export interface ClaimResult {
  id: string;
  orderId: string;
  status: AssignmentStatus;
}

/** GET /api/rider/earnings — in-app earnings summary. */
export interface EarningsSummary {
  lifetime: {
    totalEarnings: number;
    totalDeliveries: number;
    rating: number;
  };
  today: { earnings: number; deliveries: number };
  /** Current IST week (Mon–Sun), aggregated server-side. */
  week?: { earnings: number; deliveries: number };
  /** 7 IST calendar days, oldest first, aggregated over ALL deliveries. */
  last7Days?: { date: string; earnings: number; deliveries: number }[];
  /** Daily / weekly earnings goals from platform config. */
  goals?: { daily: number; weekly: number };
  recent: {
    id: string;
    orderCode: string;
    deliveredAt: string | null;
    earnings: number;
    base: number;
  }[];
}

/** A KYC document as returned by GET /api/rider/kyc (numbers are masked). */
export interface KycDoc {
  id: string;
  type: string;
  status: string;
  numberMasked?: string | null;
  numberLast4?: string | null;
  fileUrl: string; // relative to API_BASE for local storage, or absolute for S3
  fileName?: string | null;
  fileMimeType?: string | null;
  issuedOn?: string | null;
  expiresOn?: string | null;
  rejectionReason?: string | null;
  submittedAt?: string | null;
}

/** One document type the rider can / must upload, described by the server. */
export interface KycRequirement {
  type: string;
  label: string;
  required: boolean;
  needsExpiry: boolean;
  numberLabel: string;
  numberPlaceholder: string;
  hint: string | null;
}

export interface KycGating {
  enforced: boolean;
  canGoOnline: boolean;
  blockingTypes: string[];
  message: string | null;
}

export interface KycResponse {
  documents: KycDoc[];
  summary: unknown; // shape varies server-side — the app just lists documents
  /** Older servers omit the fields below; the KYC screen degrades to a list. */
  requirements?: KycRequirement[];
  accept?: string[];
  maxBytes?: number;
  gating?: KycGating;
  /** Notice to accept before the first upload; acceptedAt null = not accepted yet. */
  consent?: { version: string; title: string; points: string[]; accept: string; acceptedAt: string | null };
}

/** Rider-facing reasons for "Can't complete this delivery". */
export type FailReason =
  | 'CUSTOMER_WRONG_ADDRESS'
  | 'RESTAURANT_TOO_BUSY'
  | 'RESTAURANT_OUT_OF_STOCK'
  | 'RESTAURANT_KITCHEN_CLOSED'
  | 'RIDER_VEHICLE_ISSUE'
  | 'RIDER_PERSONAL_EMERGENCY'
  | 'CUSTOMER_UNREACHABLE'
  | 'OTHER';

// ─── Rider ⇄ staff messaging ─────────────────────────────────────────────────

/** Who the rider is talking to: their dedicated restaurant's admin, or the platform team. */
export type MessageParty = 'ADMIN' | 'SUPER_ADMIN';

/** A single chat message within a conversation. */
export interface RiderMessage {
  id: string;
  conversationId: string;
  sender: 'RIDER' | 'ADMIN' | 'SUPER_ADMIN';
  senderName: string;
  body: string;
  readByRider: boolean;
  readByStaff: boolean;
  createdAt: string;
}

/** A rider ⇄ staff conversation thread. */
export interface RiderConversation {
  id: string;
  riderId: string;
  party: MessageParty;
  restaurantId: string | null;
  restaurantName: string | null;
  subject: string | null;
  lastMessageAt: string | null;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
  /** Messages unread by the rider. */
  unreadCount: number;
  lastMessage: RiderMessage | null;
  messages: RiderMessage[];
  rider: Rider;
}

// ─── Endpoints ───────────────────────────────────────────────────────────────

export const api = {
  /** Step 1 of login — sends an OTP, rider-gated. */
  requestOtp: (phone: string) =>
    request<RequestOtpResponse>('/api/rider/auth/request-otp', {
      method: 'POST',
      body: { phone, digits: CODE_LENGTH },
      noAuth: true,
    }),

  /** Step 2 of login — verifies the OTP, returns a Bearer token. */
  verifyOtp: (phone: string, code: string) =>
    request<VerifyOtpResponse>('/api/rider/auth/verify-otp', {
      method: 'POST',
      body: { phone, code },
      noAuth: true,
    }),

  /** Texts a code if there is an application for this number; the answer is the same when there is none. */
  requestApplicationCode: (phone: string) =>
    request<{ ok: true; devCode?: string }>('/api/rider/web/application/request-otp', { method: 'POST', body: { phone, digits: CODE_LENGTH }, noAuth: true }),
  applicationStatus: (phone: string, code: string) =>
    request<ApplicationStatus>('/api/rider/web/application/verify', { method: 'POST', body: { phone, code }, noAuth: true }),

  /** Swap the current token for a fresh one (also migrates legacy tokens). 401 → session over. */
  refreshToken: () =>
    request<RefreshTokenResponse>('/api/rider/auth/refresh', { method: 'POST' }),

  /** Revoke this device's server session + push token. Best-effort on sign-out. */
  logout: () => request<{ ok: true }>('/api/rider/auth/logout', { method: 'POST' }),

  /** Lightweight self-status — online flag + last heartbeat. */
  me: () => request<RiderMe>('/api/rider/me'),

  /** Flip the rider online / offline. */
  setOnline: (online: boolean) =>
    request<RiderProfileRow>('/api/rider/online', { method: 'POST', body: { online } }),

  /** Active assignments (PENDING / ACCEPTED / PICKED_UP) with full order detail. */
  assignments: () => request<Assignment[]>('/api/rider/assignments'),

  /**
   * Liveness ping — sent every ~30s while online so the server doesn't
   * auto-offline us. Reports whether the phone's location services are on.
   * The server answers with its own view of the online flag (`online`), so the
   * app can notice it was set offline while it was in the background. Older
   * servers answer 204 (null). Carries the on-duty device context (model, OS,
   * app version, network, battery — see lib/device-context.ts).
   */
  heartbeat: (gpsEnabled: boolean, device?: DeviceContext) =>
    request<{ online?: boolean } | null>('/api/rider/heartbeat', {
      method: 'POST',
      body: device ? { gpsEnabled, device } : { gpsEnabled },
    }),

  /** Claimable orders from the shared pool (READY, unclaimed, platform-wide). */
  pool: () => request<PoolOrder[]>('/api/rider/pool'),

  /** Claim a pool order — 409 if another rider grabbed it first, 400 if offline. */
  claimOrder: (orderId: string) =>
    request<ClaimResult>(`/api/rider/pool/${orderId}/claim`, { method: 'POST' }),

  // ── Active delivery flow ──────────────────────────────────────────────────
  /** Confirm acceptance (pool claims arrive ACCEPTED already; dispatcher pushes don't). */
  acceptAssignment: (id: string) =>
    request<unknown>(`/api/rider/assignments/${id}/accept`, { method: 'POST' }),
  /** "I'm at the restaurant." Stamps a marker; status stays ACCEPTED. */
  reachRestaurant: (id: string) =>
    request<unknown>(`/api/rider/assignments/${id}/reach-restaurant`, { method: 'POST' }),
  /** "I have the food." → assignment PICKED_UP, order OUT_FOR_DELIVERY. */
  pickup: (id: string) =>
    request<unknown>(`/api/rider/assignments/${id}/pickup`, { method: 'POST' }),
  /** "I'm at the customer's door." Stamps a marker; status stays PICKED_UP. */
  reachCustomer: (id: string) =>
    request<unknown>(`/api/rider/assignments/${id}/reach-customer`, { method: 'POST' }),
  /**
   * Customer can't be reached at the drop. Moves the order to
   * CUSTOMER_UNREACHABLE and alerts Flavrly support (live-ops escalation).
   * Only valid after reachCustomer; 409 otherwise.
   */
  customerUnreachable: (id: string, note?: string) =>
    request<{ ok: true; orderStatus: 'CUSTOMER_UNREACHABLE' }>(
      `/api/rider/assignments/${id}/customer-unreachable`,
      { method: 'POST', body: note ? { note } : {} }
    ),
  /**
   * Masked call: Flavrly rings the rider's phone, then connects them to the
   * customer — neither sees the other's number. Errors carry a machine code in
   * `body.error` (telephony_unavailable, rate_limited, customer_phone_missing,
   * call_failed, test_account, not_active) with rider-facing copy as the message.
   */
  callCustomer: (id: string) =>
    request<{ ok: true; callId: string; message: string }>(
      `/api/rider/assignments/${id}/call-customer`,
      { method: 'POST', body: {} }
    ),
  /** Hand-over — verifies the customer's OTP. 400 on mismatch. */
  deliver: (id: string, otp: string) =>
    request<unknown>(`/api/rider/assignments/${id}/deliver`, {
      method: 'POST',
      body: { otp },
    }),

  /**
   * "Can't do this pickup" / "Can't deliver". Before pickup the order goes back
   * to the pool (outcome 'released'); after pickup it becomes DELIVERY_FAILED
   * and support is alerted (outcome 'failed'). 409 if no longer active.
   */
  failAssignment: (id: string, reason: FailReason, note?: string) =>
    request<{ ok: true; outcome?: 'released' | 'failed' }>(`/api/rider/assignments/${id}/fail`, {
      method: 'POST',
      body: note ? { reason, note } : { reason },
    }),

  // ── Live location ─────────────────────────────────────────────────────────
  /**
   * High-frequency GPS ping — fans out to customer + admin trackers via SSE.
   * `accuracy` (metres) and `mocked` (the OS fake-GPS flag) are operational
   * location-integrity signals: the server never uses a mocked fix as a live
   * position and scores it for anti-fraud review.
   */
  sendLocation: (
    lat: number,
    lng: number,
    orderId?: string,
    speedKph?: number,
    recordedAt?: number,
    accuracy?: number,
    mocked?: boolean,
  ) =>
    request<{ ok: true; orderActive?: boolean }>('/api/rider/location', {
      method: 'POST',
      body: {
        lat,
        lng,
        ...(orderId ? { orderId } : {}),
        ...(speedKph != null ? { speedKph } : {}),
        ...(accuracy != null && accuracy >= 0 ? { accuracy } : {}),
        ...(mocked ? { mocked: true } : {}),
        // Fix time (ms epoch) — lets the server ignore stale / out-of-order points.
        ...(recordedAt != null && Number.isFinite(recordedAt)
          ? { recordedAt: Math.round(recordedAt), sentAt: Date.now() }
          : {}),
      },
    }).then((r) => {
      screenSentAt = Date.now();
      return r;
    }),

  // ── Earnings, push, proof-of-delivery ─────────────────────────────────────
  /** Lifetime + today's earnings and recent delivered runs. */
  earnings: () => request<EarningsSummary>('/api/rider/earnings'),

  /** Register this device's Expo push token, and the language its pushes should be in. */
  registerPushToken: (token: string, language: AppLang) =>
    request<{ ok: true }>('/api/rider/push-token', { method: 'POST', body: { token, language } }),

  /**
   * Device attestation (Google Play Integrity, Android). Posts the integrity
   * token at sign-in / shift start; the server verifies it and stores only the
   * device/app verdict. Degrades cleanly — `configured:false` when Play
   * Integrity isn't set up on the server, and nothing blocks.
   */
  integrityNonce: () => request<{ configured: boolean; nonce: string | null }>('/api/rider/integrity'),

  verifyIntegrity: (token: string) =>
    request<{ configured: boolean; verdict: string }>('/api/rider/integrity', {
      method: 'POST',
      body: { token },
    }),

  /** Multipart upload of the proof-of-delivery photo for an assignment. */
  uploadDeliveryPhoto: async (
    assignmentId: string,
    fileUri: string
  ): Promise<{ url: string }> => {
    const form = new FormData();
    form.append('photo', filePart(fileUri, 'delivery.jpg', 'image/jpeg'));
    return upload(`/api/rider/assignments/${assignmentId}/photo`, form);
  },

  /**
   * Multipart upload of the rider's profile photo. Updates User.avatarUrl
   * server-side and returns the saved URL (relative for local storage,
   * absolute for S3).
   */
  uploadAvatar: async (fileUri: string): Promise<{ avatarUrl: string }> => {
    const form = new FormData();
    form.append('photo', filePart(fileUri, 'avatar.jpg', 'image/jpeg'));
    return upload('/api/rider/avatar', form);
  },

  // ── Rider ⇄ staff messaging ───────────────────────────────────────────────
  /** All of the rider's conversations (with their restaurant admin and the platform team). */
  conversations: () =>
    request<{ conversations: RiderConversation[] }>('/api/rider/messages'),

  /** A single conversation thread — marks staff messages read. */
  conversation: (id: string) =>
    request<{ conversation: RiderConversation }>(`/api/rider/messages/${id}`),

  /** Start (or append to) a conversation with a party. 409 if ADMIN with no dedicated restaurant. */
  sendMessageToParty: (party: MessageParty, body: string) =>
    request<{ conversation: RiderConversation }>('/api/rider/messages', {
      method: 'POST',
      body: { party, body },
    }),

  /** Reply within an existing conversation thread. */
  replyToConversation: (id: string, body: string) =>
    request<{ conversation: RiderConversation }>(`/api/rider/messages/${id}`, {
      method: 'POST',
      body: { body },
    }),

  // ── Profile & KYC ─────────────────────────────────────────────────────────
  /** Rider's KYC documents (masked) + status summary. */
  kyc: () => request<KycResponse>('/api/rider/kyc'),

  /** Record that the rider accepted a privacy notice (versions: web lib/rider-consent.ts). */
  recordConsent: (kind: 'kyc' | 'location' | 'agreement', version: string) =>
    request<{ ok: true }>('/api/rider/consent', { method: 'POST', body: { kind, version } }),

  agreement: () => request<{ agreement: RiderAgreement }>('/api/rider/consent'),

  /** Answer the restaurant of `me().dedicatedAskedBy`. 409: cash must be handed in first, or the question is gone. */
  answerDedicated: (restaurantId: string, accept: boolean) =>
    request<{ ok: true }>('/api/rider/dedicated', { method: 'POST', body: { restaurantId, accept } }),

  /** Ask for the account and documents to be deleted. */
  requestAccountDeletion: () =>
    request<{ requestedAt: string; settleFirst: string[] }>('/api/rider/account-deletion', { method: 'POST' }),

  /**
   * Multipart upload of one KYC document (replaces any earlier upload of the
   * same type). Server errors are plain text (400/413/415) — surfaced verbatim.
   */
  uploadKyc: async (input: {
    type: string;
    number: string;
    expiresOn?: string | null;
    issuedOn?: string | null;
    file: { uri: string; name: string; mimeType: string };
  }): Promise<{ document: KycDoc }> => {
    const form = new FormData();
    form.append('type', input.type);
    form.append('number', input.number);
    if (input.expiresOn) form.append('expiresOn', input.expiresOn);
    if (input.issuedOn) form.append('issuedOn', input.issuedOn);
    form.append('file', filePart(input.file.uri, input.file.name, input.file.mimeType));
    return upload('/api/rider/kyc', form);
  },

  /** Self-service profile edit — name / email. */
  updateProfile: (patch: { name?: string; email?: string | null }) =>
    request<{ ok: true; profile: { name: string | null; email: string | null } }>(
      '/api/rider/profile',
      { method: 'PATCH', body: patch }
    ),

  /** Raw CSV text of the rider's earnings statement, for in-app export/sharing. */
  fetchStatementText: () => request<string>('/api/rider/reports/statement?format=csv'),

  // ── Batch invitations (mid-delivery "add this order to your route?") ──────
  /** Currently-pending batch invitations for this rider. */
  batchInvitations: () =>
    request<{ invitations: BatchInvitation[] }>('/api/rider/batch-invitations'),

  /** Accept a batch invitation by id. */
  acceptBatchInvitation: (id: string) =>
    request<{ ok: true; assignmentId: string; orderId: string }>(
      `/api/rider/batch-invitations/${id}/accept`,
      { method: 'POST' }
    ),

  /** Decline a batch invitation by id, with an optional free-text reason. */
  declineBatchInvitation: (id: string, reason?: string) =>
    request<{ ok: true; status: string; noop?: boolean }>(
      `/api/rider/batch-invitations/${id}/decline`,
      { method: 'POST', body: reason ? { reason } : undefined }
    ),
};

/**
 * A pending batch invitation, as returned by GET /api/rider/batch-invitations.
 * Mirrors the SerializedBatchInvitation shape on the server side — keep in
 * sync with `apps/web/src/app/api/rider/batch-invitations/_helpers.ts`.
 */
export interface BatchInvitation {
  id: string;
  orderId: string;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'CANCELLED';
  detourKm: number;
  extraEarnings: number;
  pickupEtaMin: number | null;
  invitedAt: string;
  expiresAt: string;
  secondsLeft: number;
  order: {
    code: string;
    total: number;
    branchName: string;
    customerArea: string;
  };
}
