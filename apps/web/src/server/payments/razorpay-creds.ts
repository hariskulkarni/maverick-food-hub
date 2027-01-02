/**
 * Which Razorpay account collects a payment, and which keys can still reach the account that did.
 *
 * New payments walk child -> parent -> platform env and stop at the first restaurant that has its own
 * Razorpay row. If that row is unusable the answer is null: money never moves to the parent or the
 * platform because someone's keys are broken. A DISCONNECTED row counts as "has none".
 *
 * Existing payments use the owner recorded on them. Disconnecting keeps the encrypted keys and changing
 * keys keeps the previous ones (`_history` inside the encrypted blob), so old payments stay refundable.
 */
import type { IntegrationCredential, Prisma } from '@prisma/client';
import { prisma } from '../db';
import { log } from '../log';
import { brand } from '@/lib/brand';
import type { RzpBlocker, RzpSetupStatus } from '@/lib/razorpay-types';
import { decryptJSON, encryptJSON } from '../crypto';
import { mayUsePlatformGateway } from './platform-scope';
import { RazorpayApiError, razorpayRequest, type RazorpayCreds } from './razorpay-api';

export const RAZORPAY_PLATFORM_OWNER = 'platform';
/** Start of the owner id of a restaurant's test keys: on test payments, and in the test webhook URL. */
export const TEST_OWNER = 'test_';
/** The restaurant behind an owner id, or null for the platform. */
export const ownerRestaurantId = (ownerId: string) => (ownerId === RAZORPAY_PLATFORM_OWNER ? null : ownerId.startsWith(TEST_OWNER) ? ownerId.slice(TEST_OWNER.length) : ownerId);
export const RAZORPAY_WEBHOOK_EVENTS = [
  'payment.authorized', 'payment.captured', 'payment.failed', 'order.paid', 'payment_link.paid',
  'refund.created', 'refund.processed', 'refund.failed', 'refund.speed_changed',
  'payment.dispute.created', 'payment.dispute.under_review', 'payment.dispute.action_required',
  'payment.dispute.won', 'payment.dispute.lost', 'payment.dispute.closed',
];
const MAX_GROUP_DEPTH = 5;

export interface RazorpayOwner {
  ownerId: string;
  creds: RazorpayCreds;
  webhookSecrets: string[];
  mode: 'test' | 'live';
}

type KeySet = { keyId: string; keySecret: string; webhookSecret: string };
type Loaded = { current: KeySet; history: KeySet[] };

/** Anything that is not clearly a live key is treated as a test key. */
const modeOf = (keyId: string): 'test' | 'live' => (keyId.startsWith('rzp_live_') ? 'live' : 'test');
/** The demo site takes test keys only, the live site live keys only, a developer's machine both. */
export const keyModeHere = (): 'test' | 'live' | null => (process.env.DEMO_MODE === 'true' ? 'test' : process.env.NODE_ENV === 'production' ? 'live' : null);
/** Why a key cannot be used for real orders on this site, or null. */
export function wrongKeyMode(keyId: string): RzpBlocker | null {
  const here = keyModeHere();
  if (!here || modeOf(keyId) === here) return null;
  return here === 'live'
    ? { code: 'TEST_KEYS_IN_PRODUCTION', message: 'These are Razorpay test keys. Live keys are needed to take real payments. Use test keys on the Test Mode tab.' }
    : { code: 'LIVE_KEYS_IN_DEMO', message: 'This is the demo site. Use Razorpay test keys here, never live ones.' };
}
export const razorpayNewPaymentsDisabled = () => process.env.RAZORPAY_NEW_PAYMENTS_DISABLED === 'true';

function toOwner(ownerId: string, keys: KeySet, all: Loaded): RazorpayOwner {
  // Razorpay signs retries of older events with the secret that was set when they were created.
  const previous = all.history.find((h) => h.webhookSecret && h.webhookSecret !== all.current.webhookSecret);
  return {
    ownerId,
    creds: { keyId: keys.keyId, keySecret: keys.keySecret },
    webhookSecrets: [all.current.webhookSecret, previous?.webhookSecret].filter((s): s is string => !!s),
    mode: modeOf(keys.keyId),
  };
}

function platformKeys(): Loaded | null {
  const { RAZORPAY_KEY_ID: keyId, RAZORPAY_KEY_SECRET: keySecret, RAZORPAY_WEBHOOK_SECRET: webhookSecret = '', RAZORPAY_WEBHOOK_SECRET_PREVIOUS: old } = process.env;
  if (!keyId || !keySecret) return null;
  return { current: { keyId, keySecret, webhookSecret }, history: old ? [{ keyId, keySecret, webhookSecret: old }] : [] };
}

/** Decrypted keys of a stored row, or null when it cannot be used. */
export function readRazorpayRow(row: Pick<IntegrationCredential, 'configEncrypted'>): Loaded | null {
  try {
    const { _history, ...c } = decryptJSON<Record<string, string>>(row.configEncrypted);
    if (!c.keyId || !c.keySecret) return null;
    return {
      current: { keyId: c.keyId, keySecret: c.keySecret, webhookSecret: c.webhookSecret ?? '' },
      history: _history ? (JSON.parse(_history) as KeySet[]) : [],
    };
  } catch (e) {
    // Name only: the message of a JSON error quotes the decrypted text.
    log.error({ err: (e as Error).name }, 'razorpay: a stored key record cannot be read');
    return null;
  }
}

const findRow = (restaurantId: string, provider: 'RAZORPAY' | 'RAZORPAY_TEST' = 'RAZORPAY') =>
  prisma.integrationCredential.findUnique({ where: { restaurantId_provider: { restaurantId, provider } } });

type Found = { ownerId: string; row: IntegrationCredential | null };

/** Nearest restaurant, from this one upwards, whose row passes `accept`; otherwise the platform account. */
async function nearestOwner(restaurantId: string, accept: (row: IntegrationCredential) => boolean, provider?: 'RAZORPAY_TEST'): Promise<Found> {
  let id: string | null = restaurantId;
  const seen = new Set<string>();
  while (id && !seen.has(id) && seen.size < MAX_GROUP_DEPTH) {
    seen.add(id);
    const row = await findRow(id, provider);
    if (row && accept(row)) return { ownerId: id, row };
    const r: { parentId: string | null } | null = await prisma.restaurant.findUnique({ where: { id }, select: { parentId: true } });
    id = r?.parentId ?? null;
  }
  return { ownerId: RAZORPAY_PLATFORM_OWNER, row: null };
}

const connectedOwner = (restaurantId: string) => nearestOwner(restaurantId, (r) => r.status !== 'DISCONNECTED');

/** Why these keys cannot take a new payment. */
function keyBlockers(found: Found, keys: Loaded | null): RzpBlocker[] {
  if (found.row && found.row.status !== 'CONNECTED') return [{ code: 'KEYS_FAILED', message: 'The saved Razorpay keys failed their last check. Enter them again.' }];
  if (!keys) {
    return [
      found.row
        ? { code: 'KEYS_FAILED', message: 'The saved Razorpay keys cannot be read. Enter them again.' }
        : { code: 'NOT_CONNECTED', message: 'Razorpay is not connected.' },
    ];
  }
  const out: RzpBlocker[] = [];
  if (!keys.current.webhookSecret) out.push({ code: 'WEBHOOK_SECRET_MISSING', message: 'The webhook signing secret is missing.' });
  const wrong = wrongKeyMode(keys.current.keyId);
  if (wrong) out.push(wrong);
  return out;
}

const loadFound = (f: Found): Loaded | null =>
  f.row ? readRazorpayRow(f.row) : process.env.PAYMENT_PROVIDER?.toLowerCase() === 'razorpay' ? platformKeys() : null;

/** Test keys of the nearest restaurant that saved some. Nothing else stands in for them, above all no live key. */
async function testOwnerForNew(restaurantId: string): Promise<RazorpayOwner | null> {
  const { ownerId, row } = await nearestOwner(restaurantId, (r) => r.status === 'CONNECTED', 'RAZORPAY_TEST');
  return row && razorpayOwnerById(TEST_OWNER + ownerId);
}

/**
 * The account a new payment must use, or null when Razorpay cannot take one. Never falls through a broken row.
 * `test` comes from the order, or from the payment mode when there is no order yet.
 */
export async function resolveRazorpayForNew(restaurantId: string, test: boolean): Promise<RazorpayOwner | null> {
  if (razorpayNewPaymentsDisabled()) return null;
  if (test) return testOwnerForNew(restaurantId);
  const found = await connectedOwner(restaurantId);
  if (!found.row && !(await mayUsePlatformGateway(restaurantId))) return null;
  const keys = loadFound(found);
  const blockers = keyBlockers(found, keys);
  if (!keys || blockers.length) {
    if (found.row) log.warn({ restaurantId, ownerId: found.ownerId, blockers: blockers.map((b) => b.code) }, 'razorpay: configured but not accepting payments');
    return null;
  }
  return toOwner(found.ownerId, keys.current, keys);
}

/** All keys of one owner, connected or not. */
async function loadOwner(ownerId: string): Promise<Loaded | null> {
  if (ownerId === RAZORPAY_PLATFORM_OWNER) return platformKeys();
  if (ownerId.startsWith(TEST_OWNER)) {
    const testRow = await findRow(ownerId.slice(TEST_OWNER.length), 'RAZORPAY_TEST');
    const keys = testRow && readRazorpayRow(testRow);
    return keys?.current.keyId.startsWith('rzp_test_') ? keys : null; // checked on every use, not only when saved
  }
  const row = await findRow(ownerId);
  return row && readRazorpayRow(row);
}

/** `${old key}>${current key}` pairs already compared: same Razorpay account or not. */
const sameAccount = new Map<string, boolean>();

/**
 * The account that holds an existing payment. Works after disconnect, key rotation and gateway switch.
 * Null means "cannot tell right now": callers change nothing.
 */
export async function resolveRazorpayForPayment(p: {
  credentialOwnerId: string | null;
  gatewayKeyId: string | null;
  orderId: string;
}): Promise<RazorpayOwner | null> {
  let ownerId = p.credentialOwnerId;
  if (!ownerId) {
    // Rows from before the owner was recorded: the nearest keys the restaurant has or had.
    const order = await prisma.order.findUnique({ where: { id: p.orderId }, select: { branch: { select: { restaurantId: true } } } });
    if (!order) return null;
    ownerId = (await nearestOwner(order.branch.restaurantId, () => true)).ownerId;
  }
  const keys = await loadOwner(ownerId);
  if (!keys) return null;
  const { current } = keys;
  if (!p.gatewayKeyId || p.gatewayKeyId === current.keyId) return toOwner(ownerId, current, keys);

  // The key changed since. A rotated key still sees the payment; a different account does not, and needs the old key.
  const old = keys.history.find((h) => h.keyId === p.gatewayKeyId);
  const pair = `${p.gatewayKeyId}>${current.keyId}`;
  let same = sameAccount.get(pair);
  if (same === undefined) {
    const ref = await prisma.payment.findFirst({
      where: {
        orderId: p.orderId,
        providerName: 'razorpay',
        gatewayKeyId: p.gatewayKeyId,
        OR: [{ providerRef: { startsWith: 'order_' } }, { gatewayPaymentId: { not: null } }, { gatewayLinkId: { not: null } }],
      },
      select: { providerRef: true, gatewayPaymentId: true, gatewayLinkId: true },
    });
    if (ref) {
      const path = ref.providerRef?.startsWith('order_')
        ? `/orders/${ref.providerRef}`
        : ref.gatewayPaymentId
          ? `/payments/${ref.gatewayPaymentId}`
          : `/payment_links/${ref.gatewayLinkId}`;
      try {
        await razorpayRequest(toOwner(ownerId, current, keys).creds, 'GET', path);
        same = true;
      } catch (e) {
        // 401/403 says the current key is bad, not that the account differs.
        const definite = e instanceof RazorpayApiError && e.definite && e.status !== 401 && e.status !== 403;
        if (!definite) return old ? toOwner(ownerId, old, keys) : null;
        same = false;
      }
      sameAccount.set(pair, same);
    } else {
      same = !old;
    }
  }
  if (same) return toOwner(ownerId, current, keys);
  return old ? toOwner(ownerId, old, keys) : null;
}

/** One owner by the id in its webhook URL. */
export async function razorpayOwnerById(ownerId: string): Promise<RazorpayOwner | null> {
  const keys = await loadOwner(ownerId);
  return keys && toOwner(ownerId, keys.current, keys);
}

/** Every key secret an owner has used: a checkout opened before a rotation is signed with the old one. */
export async function razorpayKeySecrets(ownerId: string): Promise<string[]> {
  const keys = await loadOwner(ownerId);
  return keys ? [...new Set([keys.current, ...keys.history].map((k) => k.keySecret))] : [];
}

/** Every live account we may still have to talk to, disconnected ones included. */
export async function listRazorpayOwners(): Promise<RazorpayOwner[]> {
  const rows = await prisma.integrationCredential.findMany({ where: { provider: 'RAZORPAY' }, orderBy: { createdAt: 'asc' } });
  const out: RazorpayOwner[] = [];
  const env = platformKeys();
  if (env) out.push(toOwner(RAZORPAY_PLATFORM_OWNER, env.current, env));
  for (const row of rows) {
    const keys = readRazorpayRow(row);
    if (keys) out.push(toOwner(row.restaurantId, keys.current, keys));
    else log.error({ ownerId: row.restaurantId }, 'razorpay: stored keys cannot be read');
  }
  return out;
}

/** This site's own address. The demo shares the live site's build, and brand.url is fixed at build time. */
export const razorpaySiteUrl = () => ((process.env.DEMO_MODE === 'true' && process.env.NEXTAUTH_URL) || brand.url).replace(/\/$/, '');
export const razorpayWebhookUrl = (ownerId: string) => `${razorpaySiteUrl()}/api/payments/rzp/webhook/${ownerId}`;

/** Store checked keys, moving the ones they replace into the history. */
export async function saveRazorpayKeys(restaurantId: string, next: KeySet, summary: Prisma.InputJsonValue, userId?: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "IntegrationCredential" WHERE "restaurantId" = ${restaurantId} AND "provider" = 'RAZORPAY' FOR UPDATE`;
    const where = { restaurantId_provider: { restaurantId, provider: 'RAZORPAY' as const } };
    const row = await tx.integrationCredential.findUnique({ where });
    const old = row && readRazorpayRow(row);
    const changed = old && (old.current.keyId !== next.keyId || old.current.keySecret !== next.keySecret || old.current.webhookSecret !== next.webhookSecret);
    const history = old ? (changed ? [old.current, ...old.history] : old.history) : [];
    const data = {
      status: 'CONNECTED' as const,
      configEncrypted: encryptJSON({ ...next, _history: JSON.stringify(history) }),
      summary,
      lastTestedAt: new Date(),
      lastError: null,
    };
    await tx.integrationCredential.upsert({ where, update: data, create: { ...data, restaurantId, provider: 'RAZORPAY', createdById: userId ?? null } });
  });
}

export const maskKeyId = (id: string) => `${id.slice(0, 9)}••••${id.slice(-4)}`;

/** Everything a screen needs to say whether Razorpay works for this restaurant and, if not, why. */
export async function razorpaySetupStatus(restaurantId: string): Promise<RzpSetupStatus> {
  const { resolveGatewayKey } = await import('./index');
  const [found, own, activeGateway] = await Promise.all([connectedOwner(restaurantId), findRow(restaurantId), resolveGatewayKey(restaurantId, false)]);
  const keys = loadFound(found);
  const isPlatform = !found.row;
  const has = !isPlatform || !!keys;
  const inherited = has && found.ownerId !== restaurantId;
  const [owner, lastEvent, openPayments] = await Promise.all([
    has && !isPlatform ? prisma.restaurant.findUnique({ where: { id: found.ownerId }, select: { id: true, name: true } }) : null,
    has
      ? prisma.paymentWebhookEvent.findFirst({
          where: { provider: 'razorpay', restaurantId: found.ownerId },
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true },
        })
      : null,
    prisma.payment.count({
      where: { providerName: 'razorpay', status: { in: ['PENDING', 'AUTHORIZED'] }, extraCapturedAt: null, order: { branch: { restaurantId } } },
    }),
  ]);
  const blockers = keyBlockers(found, keys);
  if (razorpayNewPaymentsDisabled()) blockers.push({ code: 'PAYMENTS_PAUSED', message: 'New Razorpay payments are switched off for the whole platform.' });
  if (has && activeGateway === 'PHONEPE' && !blockers.length) blockers.push({ code: 'PHONEPE_ACTIVE', message: 'This restaurant has its own PhonePe, which is used before the shared Razorpay account.' });
  return {
    connection: !has ? 'DISCONNECTED' : !keys || (found.row && found.row.status !== 'CONNECTED') ? 'FAILED' : 'CONNECTED',
    owner: !has ? null : isPlatform ? { id: RAZORPAY_PLATFORM_OWNER, name: brand.name } : owner,
    inherited,
    activeGateway: activeGateway === 'RAZORPAY' && blockers.length ? null : activeGateway,
    site: keyModeHere() === 'test' ? 'demo' : 'live',
    mode: keys ? modeOf(keys.current.keyId) : null,
    keyIdMasked: keys ? maskKeyId(keys.current.keyId) : null,
    // Not connected yet: the URL this restaurant will need, so it can be set up in the Dashboard first.
    webhookUrl: razorpayWebhookUrl(has ? found.ownerId : restaurantId),
    webhookSecretSet: !!keys?.current.webhookSecret,
    webhookEvents: RAZORPAY_WEBHOOK_EVENTS,
    lastWebhookAt: lastEvent?.createdAt.toISOString() ?? null,
    lastError: (own ?? found.row)?.lastError ?? null,
    acceptingPayments: blockers.length === 0,
    blockers,
    openPayments,
  };
}
