# Razorpay build contract

Frozen. If it is wrong, stop and report; do not work around it. Paths are under `apps/web/`.
Background: `~/flavrly-pg-evidence/2026-12-27-razorpay/` A1 (threat model, target design section 3, invariants R1-R21 section 5), R1 (checkout), R2 (webhooks, refunds, disputes, fixtures), R3 (settlements).

## Rules
1. A webhook, a browser callback and a cron tick are hints. Payment state comes from a server-side fetch.
2. One capture writer (`captureRazorpayPayment`), which locks the Order row. No gateway call while a lock is held.
3. `definite: false` from `razorpayRequest` means unknown outcome: change nothing, or stay PENDING.
4. Use the payment's recorded owner, never "the current gateway". Never fall through to another owner because a config is broken.
5. States only move forward. CAPTURED never goes back; COMPLETED refunds never go back.
6. PhonePe and youpi/Flavrly PG behaviour stays as is, except: `credentialOwnerId` is recorded for PhonePe sessions too, and FAILED refunds stop using up the refund cap. Their existing tests must pass unedited.
7. Integer paise at the gateway boundary. INR only.
8. No secrets, phone, email, VPA or card data in logs, notes or responses. Store trimmed webhook payloads.
9. New files only where needed. No new npm dependency.

## Decisions
- Late or duplicate capture: automatic full refund to source, plus operator alert.
- Restaurant cancels a paid order (order board or Novaryq void): automatic full refund to source, wallet money and points returned (`src/server/cancel-refund.ts`). Razorpay and PhonePe only. Flavrly PG, support cancellations and failed deliveries stay in the review queue.
- Razorpay reservation deposits: off for launch; the reservation flow offers pay at restaurant. Existing deposits stay readable.
- Pay at door: Razorpay Payment Link; capture closes the COD record like PhonePe does. PhonePe door flow unchanged.
- Real orders: the live site takes `rzp_live_` keys only and the demo site (`DEMO_MODE=true`) takes `rzp_test_` keys only, when saving and at checkout.
- Test Mode on the live site: credential row `RAZORPAY_TEST`, table `RazorpayTestPayment`, webhook id `test_<restaurantId>`. It never reads or writes Order, Payment or Refund (`src/server/razorpay/test-mode.ts`).
- `RAZORPAY_NEW_PAYMENTS_DISABLED=true` stops new sessions only; webhooks, reconcile and refunds keep running.
- A webhook secret is required before Razorpay accepts payments.
- Dispute accept/contest stays in the Razorpay Dashboard; we mirror and alert.
- Wallet stays available as refund destination. When the restaurant collected the money, ORIGINAL_PAYMENT is the preselected choice and the screen says a wallet refund makes Flavrly owe it.
- Gateway precedence (PhonePe before Razorpay) is unchanged; screens must show which one is active.

## Interfaces
```ts
// src/server/payments/razorpay-creds.ts (CORE)
type RazorpayOwner = { ownerId: string /* restaurantId | "platform" */; creds: RazorpayCreds; webhookSecrets: string[]; mode: 'test' | 'live' };
resolveRazorpayForNew(restaurantId: string): Promise<RazorpayOwner | null>;           // fails closed on an unusable own row
resolveRazorpayForPayment(p: { credentialOwnerId; gatewayKeyId; orderId }): Promise<RazorpayOwner | null>; // works after disconnect or rotation
listRazorpayOwners(): Promise<RazorpayOwner[]>;
razorpaySetupStatus(restaurantId: string): Promise<RzpSetupStatus>;
// src/server/payments/reconcile.ts (CORE)
reconcileRazorpayPayment(paymentId: string, source: string): Promise<{ state: 'CAPTURED' | 'PENDING' | 'UNPAID' | 'UNKNOWN' }>;
// src/server/razorpay/refunds.ts (MONEY)
refundRazorpayPayment(a: { paymentId: string; amountPaise: number; reason: string | null; actorId: string | null }): Promise<{ refundId: string; status: 'PENDING' | 'COMPLETED' | 'FAILED' }>;
autoRefundRazorpay(paymentId: string, cause: 'LATE_CAPTURE' | 'EXTRA_CAPTURE' | 'RESTAURANT_CANCEL', actorId?: string | null): Promise<void>; // idempotent: one per payment
applyRazorpayRefundEntity(owner: string, entity: unknown): Promise<void>;                       // webhook and sweep
sweepRazorpayRefunds(opts: { deadline: number }): Promise<{ checked: number }>;
// src/server/razorpay/disputes.ts (MONEY)
applyRazorpayDisputeEntity(owner: string, entity: unknown): Promise<void>;
// src/server/razorpay/daily.ts (MONEY): settlements, recon rows, disputes for every owner
runRazorpayDaily(): Promise<Record<string, unknown>>;
```
Fetched payment and refund entities stay `unknown` at the boundary and are parsed with zod.

Webhook: `POST /api/payments/rzp/webhook/[credentialId]`; `platform` = env account. The old `/api/payments/razorpay/webhook` stays as an alias for `platform`. `/api/payments/webhook` is deleted. Verify HMAC on the raw body against current and previous secret, store, answer 200, process with Next `after()`; the sweep replays what is left.
Jobs (cron, `x-internal-secret`): `/api/platform/jobs/razorpay/run` each minute (replay inbox, reconcile, heal, refunds; about 40 s budget, own lease); `/api/platform/jobs/razorpay-daily/run` once a day.
`sweepUnpaidOnlineOrders` reconciles an order's Razorpay payments itself and acts only on `UNPAID`.

Screens' API (MONEY; types in `src/lib/razorpay-types.ts`):
| Route | Returns |
|---|---|
| GET `/api/admin/razorpay/status` | RzpSetupStatus |
| GET `/api/platform/razorpay/status?restaurantId=` | RzpSetupStatus |
| GET `/api/{admin,platform}/razorpay/{payments,refunds,disputes,settlements}?cursor=&status=&restaurantId=` | RzpPage<row> |
| GET `/api/{admin,platform}/razorpay/attention` | RzpAttention |
| POST `/api/platform/razorpay/payments/[id]/recheck` | { state } |
| POST `/api/platform/razorpay/refunds/[id]/recheck` | { status } |
| POST `/api/platform/razorpay/refunds/[id]/retry` | { status }: a failed refund of a late or extra payment, sent again as a new attempt |
| GET, PUT, DELETE `/api/admin/razorpay/test` | RzpTestStatus; super admin adds `?restaurantId=` |
| POST `/api/admin/razorpay/test/payments` | opens a test checkout or payment link |
| POST `/api/admin/razorpay/test/payments/[id]` | RzpTestPayment; `check`, `confirm` or `refund` |
Admin routes are bound to `currentRestaurant()` and ignore `restaurantId`. Platform routes need SUPER_ADMIN. Writes are audited.

Checkout session additions (`OnlinePaymentSession`): `prefill?: { name?, email?, contact? }`, `callbackUrl?: string`. Callback route `POST /api/payments/rzp/callback` (CORE) accepts Razorpay's form post, reconciles, and redirects 303 to `/checkout/payment-status?orderId=`. It never trusts the form for state.
Customer status: GET `/api/payments/rzp/status?orderId=` (CORE) returns `{ state: 'PAID' | 'CONFIRMING' | 'UNPAID' | 'REFUNDING' | 'NOT_REFUNDED', refundSent?: boolean }`, owner only. `NOT_REFUNDED`: the order is closed, the money is captured and no refund is under way. `refundSent` comes with `REFUNDING` and means the refund is complete.

## Ownership
| Agent | Files |
|---|---|
| CORE | `src/server/payments/**` except `razorpay-api.ts`; `src/app/api/payments/**`; `src/server/integrations/**`; `src/server/jobs/{unpaid-online-orders-sweep,razorpay-*}.ts`; `src/app/api/platform/jobs/{razorpay,phonepe-reconcile}/**`; `src/server/http/{csrf,rate-limit-paths}.ts`; `src/middleware.ts`; `next.config.mjs`; `src/server/reservations.ts`; reservation and rider collect-online API routes; `src/app/api/orders/**`; `deploy/flavrly-jobs.cron`; env examples |
| MONEY | `src/server/refunds.ts`; `src/server/settlement.ts`; `src/server/razorpay/**`; `src/app/api/{admin,platform}/razorpay/**`; settlement, refund and rider-payout API routes and `src/app/platform/rider-payouts/**` |
| UI-CUSTOMER | `src/app/(customer)/**`; `src/lib/{launch-payment,razorpay-checkout,checkout-helpers}.ts`; `src/app/sitemap.ts`; customer help content |
| UI-OPS | `src/app/admin/**`; `src/app/platform/**` except rider-payouts; `src/components/razorpay/**`; restaurant help content |
| Lead | `prisma/**`, `razorpay-api.ts`, `razorpay-types.ts`, this file, git |

Each agent writes tests for its own code (`__tests__/`, or `tests/db/rzp-*.test.ts` for real Postgres). Need a change in someone else's file: message the owner's need in your final report, do not edit it.
