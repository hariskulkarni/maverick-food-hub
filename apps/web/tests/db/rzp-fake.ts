/**
 * Local fake Razorpay for real-Postgres tests. Nothing here talks to the internet.
 *
 *   const rzp = await startFakeRazorpay();          // sets RAZORPAY_API_BASE
 *   rzp.addKey('rzp_test_a', 'secret-a', 'acctA');  // two keys on one account = a rotated key
 *   const pay = rzp.pay(orderId);                   // customer pays: captured by default
 *   rzp.pay(orderId, { status: 'authorized' });     // authorised only; call again for a double payment
 *   rzp.fail('POST /orders', 'accept-then-drop');   // next call: 500 | drop | accept-then-drop | hang
 *   rzp.count('POST /payments/:id/refund');         // how often the server was asked
 *   await rzp.close();
 */
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export type FailMode = '500' | '429' | 'drop' | 'accept-then-drop' | 'hang';
type Row = Record<string, any>;
interface Account {
  orders: Map<string, Row>;
  payments: Map<string, Row>;
  refunds: Map<string, Row>;
  links: Map<string, Row>;
  idempotency: Map<string, { body: string; reply: Row }>;
}

const rid = () => crypto.randomBytes(8).toString('hex').slice(0, 14);
const now = () => Math.floor(Date.now() / 1000);
const list = (items: Row[]) => ({ entity: 'collection', count: items.length, items });

class Refused extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}
const missing = () => new Refused(400, 'The id provided does not exist');

export async function startFakeRazorpay() {
  const keys = new Map<string, { secret: string; account: string }>();
  const accounts = new Map<string, Account>();
  const calls: string[] = [];
  const failures: { route: string; mode: FailMode; left: number }[] = [];
  const canned = new Map<string, unknown>();
  let refundStatus = 'processed';
  let captureAllowed = true;

  const acct = (id: string): Account => {
    let a = accounts.get(id);
    if (!a) accounts.set(id, (a = { orders: new Map(), payments: new Map(), refunds: new Map(), links: new Map(), idempotency: new Map() }));
    return a;
  };
  const find = (kind: 'orders' | 'payments' | 'links', id: string): { a: Account; row: Row } => {
    for (const a of accounts.values()) {
      const row = a[kind].get(id);
      if (row) return { a, row };
    }
    throw new Error(`fake razorpay: no ${kind} ${id}`);
  };
  const settle = (p: Row) => {
    const tax = Math.round(p.amount * 0.0036);
    Object.assign(p, { status: 'captured', captured: true, tax, fee: Math.round(p.amount * 0.02) + tax });
  };

  function handle(a: Account, method: string, parts: string[], body: Row, headers: http.IncomingHttpHeaders, query: URLSearchParams): Row {
    const [kind, id, action] = parts;
    if (kind === 'orders') {
      if (method === 'POST' && !id) {
        if (!Number.isInteger(body.amount) || body.amount < 100) throw new Refused(400, 'Order amount less than minimum amount allowed');
        if (String(body.receipt ?? '').length > 40) throw new Refused(400, 'receipt: the length must be no more than 40.');
        if ([...a.orders.values()].some((o) => o.receipt === body.receipt)) throw new Refused(400, 'Duplicate request. This request has already been processed.');
        const o = { id: `order_${rid()}`, entity: 'order', amount: body.amount, amount_paid: 0, amount_due: body.amount, currency: body.currency, receipt: body.receipt, status: 'created', attempts: 0, notes: body.notes ?? [], created_at: now() };
        a.orders.set(o.id, o);
        return o;
      }
      if (!id) return list([...a.orders.values()]);
      const o = a.orders.get(id);
      if (!o) throw missing();
      return action === 'payments' ? list([...a.payments.values()].filter((p) => p.order_id === id)) : o;
    }
    if (kind === 'payments') {
      const p = a.payments.get(id);
      if (!p) throw missing();
      if (action === 'capture') {
        if (p.status !== 'authorized') throw new Refused(400, 'This payment has already been captured');
        if (!captureAllowed) throw new Refused(400, 'Capture refused by the bank');
        if (body.amount !== p.amount) throw new Refused(400, 'Capture amount must be equal to the amount authorized');
        settle(p);
        return p;
      }
      if (action === 'refunds') return list([...a.refunds.values()].filter((r) => r.payment_id === id));
      if (action === 'refund') {
        const key = String(headers['x-refund-idempotency'] ?? '');
        const raw = JSON.stringify(body);
        const seen = key ? a.idempotency.get(key) : undefined;
        if (seen) {
          if (seen.body !== raw) throw new Refused(409, 'Different request body for the same idempotency key');
          return seen.reply;
        }
        const amount = body.amount ?? p.amount - p.amount_refunded;
        if (p.status !== 'captured') throw new Refused(400, 'The payment status should be captured for action to be taken');
        if (p.amount_refunded + amount > p.amount) throw new Refused(400, 'The refund amount provided is greater than amount captured');
        const r = { id: `rfnd_${rid()}`, entity: 'refund', amount, currency: 'INR', payment_id: id, notes: body.notes ?? [], receipt: body.receipt ?? null, acquirer_data: { arn: null }, created_at: now(), status: refundStatus, speed_processed: 'normal', speed_requested: 'normal' };
        a.refunds.set(r.id, r);
        p.amount_refunded += amount;
        if (p.amount_refunded === p.amount) p.status = 'refunded';
        if (key) a.idempotency.set(key, { body: raw, reply: r });
        return r;
      }
      return p;
    }
    if (kind === 'refunds' && id) {
      const r = a.refunds.get(id);
      if (!r) throw missing();
      return r;
    }
    if (kind === 'payment_links') {
      if (method === 'POST' && !id) {
        if (body.expire_by < now() + 15 * 60) throw new Refused(400, 'expire_by should be at least 15 minutes after current time');
        if ([...a.links.values()].some((x) => x.reference_id === body.reference_id)) throw new Refused(400, 'payment link with given reference_id already exists');
        const l = { id: `plink_${rid()}`, ...body, status: 'created', amount_paid: 0, payments: null, short_url: `https://rzp.example.test/i/${rid()}`, created_at: now() };
        a.links.set(l.id, l);
        return l;
      }
      if (!id) return { payment_links: [...a.links.values()].filter((x) => x.reference_id === query.get('reference_id')) };
      const l = a.links.get(id);
      if (!l) throw missing();
      if (action === 'notify_by') return { success: true };
      if (method === 'PATCH') {
        if (l.status !== 'created') throw new Refused(400, 'update can only be made in created or partially paid state');
        Object.assign(l, body);
      }
      if (action === 'cancel') {
        if (l.status !== 'created') throw new Refused(400, `Payment link cannot be cancelled in ${l.status} state`);
        l.status = 'cancelled';
      }
      return l;
    }
    throw new Refused(404, 'The requested URL was not found on the server.');
  }

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const path = new URL(req.url!, 'http://x').pathname.replace(/^\/v1/, '').replace(/\/$/, '');
      const route = `${req.method} ${path.replace(/\/[a-z]+_[A-Za-z0-9]+(?=\/|$)/g, (m) => (['/payment_links', '/qr_codes', '/notify_by'].includes(m) ? m : '/:id'))}`;
      calls.push(route);
      const reply = (status: number, body: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      const refuse = (status: number, description: string) => reply(status, { error: { code: 'BAD_REQUEST_ERROR', description } });

      const f = failures.find((x) => x.left > 0 && x.route === route);
      if (f) f.left--;
      if (f?.mode === '500') return reply(500, { error: { code: 'SERVER_ERROR', description: 'We are facing some trouble' } });
      if (f?.mode === '429') return refuse(429, 'Too many requests');
      if (f?.mode === 'drop') return void req.socket.destroy();
      if (f?.mode === 'hang') return;

      const [keyId, secret] = Buffer.from(String(req.headers.authorization ?? '').replace('Basic ', ''), 'base64').toString().split(':');
      const key = keys.get(keyId);
      if (!key || key.secret !== secret) return refuse(401, 'Authentication failed');
      if (canned.has(route)) return reply(200, canned.get(route));
      try {
        const raw = Buffer.concat(chunks).toString();
        const out = handle(acct(key.account), req.method!, path.split('/').filter(Boolean), raw ? JSON.parse(raw) : {}, req.headers, new URL(req.url!, 'http://x').searchParams);
        if (f?.mode === 'accept-then-drop') return void req.socket.destroy();
        reply(200, out);
      } catch (e) {
        if (e instanceof Refused) return refuse(e.status, e.message);
        reply(500, { error: { code: 'FAKE_BUG', description: (e as Error).message } });
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const previousBase = process.env.RAZORPAY_API_BASE;
  process.env.RAZORPAY_API_BASE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    addKey: (keyId: string, secret: string, account = keyId) => void keys.set(keyId, { secret, account }),
    /** The key stops working, as after a finished rotation. */
    revokeKey: (keyId: string) => void keys.delete(keyId),
    /** The customer pays an order. Returns the live payment entity: mutate it to change what the API reports. */
    pay(orderId: string, o: { status?: 'created' | 'authorized' | 'captured' | 'failed'; amount?: number; currency?: string } = {}): Row {
      const { a, row } = find('orders', orderId);
      const p: Row = { id: `pay_${rid()}`, entity: 'payment', amount: o.amount ?? row.amount, currency: o.currency ?? 'INR', status: o.status ?? 'captured', order_id: orderId, method: 'upi', amount_refunded: 0, refund_status: null, captured: false, notes: [], fee: null, tax: null, vpa: 'someone@upi', contact: '+919999999999', email: 'payer@example.test', error_description: null, created_at: now() };
      if (p.status === 'captured') settle(p);
      a.payments.set(p.id, p);
      return p;
    },
    /** The customer pays on the link's page. Not captured: the link itself says nothing about it yet, as the real one. */
    payLink(linkId: string, pay: { status?: 'authorized' | 'captured'; amount?: number } = {}): Row {
      const { a, row } = find('links', linkId);
      const o = { id: `order_${rid()}`, amount: row.amount, status: 'paid', notes: [], receipt: row.reference_id ?? null };
      a.orders.set(o.id, o);
      const p = this.pay(o.id, pay);
      row.order_id = o.id;
      if (p.status !== 'captured') return p;
      Object.assign(row, { status: 'paid', amount_paid: row.amount, order_id: o.id, payments: [{ payment_id: p.id, plink_id: linkId, status: 'captured', amount: String(p.amount), method: 'upi' }] });
      return p;
    },
    link: (id: string) => find('links', id).row,
    links: () => [...accounts.values()].flatMap((a) => [...a.links.values()]),
    order: (id: string) => find('orders', id).row,
    refundsOf: (paymentId: string) => [...find('payments', paymentId).a.refunds.values()].filter((r) => r.payment_id === paymentId),
    refundsSettleAs: (s: 'pending' | 'processed' | 'failed') => void (refundStatus = s),
    allowCapture: (v: boolean) => void (captureAllowed = v),
    /** Fixed 200 reply for a route the fake does not model, e.g. 'GET /settlements'. */
    respond: (route: string, body: unknown) => void canned.set(route, body),
    fail: (route: string, mode: FailMode, times = 1) => void failures.push({ route, mode, left: times }),
    recover: () => void (failures.length = 0),
    calls,
    count: (route: string) => calls.filter((c) => c === route).length,
    async close() {
      if (previousBase === undefined) delete process.env.RAZORPAY_API_BASE;
      else process.env.RAZORPAY_API_BASE = previousBase;
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    },
  };
}
export type FakeRazorpay = Awaited<ReturnType<typeof startFakeRazorpay>>;

/** Webhook body and headers signed the way Razorpay does it. */
export function signedEvent(event: string, payload: Row, secret: string, eventId = `evt_${rid()}`) {
  const body = JSON.stringify({
    entity: 'event',
    account_id: 'acc_test',
    event,
    contains: Object.keys(payload),
    payload: Object.fromEntries(Object.entries(payload).map(([k, entity]) => [k, { entity }])),
    created_at: now(),
  });
  const signature = crypto.createHmac('sha256', secret).update(body).digest('hex');
  return { body, headers: { 'x-razorpay-signature': signature, 'x-razorpay-event-id': eventId } as Record<string, string> };
}
