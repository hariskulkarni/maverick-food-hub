/**
 * Real-Postgres proof that a cash order is paid once at the door, in cash or online, and that when both happen
 * anyway both amounts stay recorded and people are told. The routes run for real against a local fake Razorpay.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  process.env.INTEGRATION_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
  return { session: null as unknown, emails: vi.fn(async (_: { to: string; subject: string; body: string }) => ({ ok: true })) };
});
vi.mock('@/server/realtime', () => ({ publish: vi.fn() }));
vi.mock('@/server/notifications', () => ({ notify: { sms: vi.fn(async () => undefined), email: h.emails } }));
vi.mock('@/server/notify-templates', () => ({ sendDeliveryOtpSms: async () => {} }));
vi.mock('@/server/push/milestones', () => ({ pushOrderMilestone: vi.fn(async () => undefined) }));
vi.mock('@/server/reviews/feedback-request', () => ({ requestFeedbackOnDelivered: async () => {} }));
vi.mock('@/server/auth', () => ({ auth: vi.fn(async () => h.session) }));
vi.mock('@/server/rider-auth', () => ({ auth: vi.fn(async () => h.session) }));
vi.mock('@/server/http/rate-limit', () => ({ rateLimit: async () => ({ ok: true }) }));
const phonepe = vi.hoisted(() => ({ getOrderStatus: vi.fn() }));
vi.mock('@/server/payments/phonepe', async (original) => ({ ...(await original<object>()), resolvePhonePeConfig: async () => ({}) }));
vi.mock('@/server/payments/phonepe-api', async (original) => ({ ...(await original<object>()), ...phonepe }));

import { prisma } from '@/server/db';
import { saveRazorpayKeys } from '@/server/payments/razorpay-creds';
import { reconcilePhonePeRefund } from '@/server/payments/reconcile';
import { razorpayAttention } from '@/server/razorpay/read';
import { refundOrder } from '@/server/refunds';
import { SETTLEMENT_ORDER_SELECT, settlementLineOf } from '@/server/settlement';
import { runRazorpaySweep } from '@/server/jobs/razorpay-sweep';
import { codCashInHand, ensureCodCollection } from '@/server/rider-cod';
import { GET as doorStatus, POST as doorPay } from '@/app/api/rider/assignments/[id]/collect-online/route';
import { POST as cashRoute } from '@/app/api/rider/assignments/[id]/take-cash/route';
import { POST as deliverRoute } from '@/app/api/rider/assignments/[id]/deliver/route';
import { POST as waiveRoute } from '@/app/api/platform/cod/[id]/waive/route';
import { POST as webhookRoute } from '@/app/api/payments/rzp/webhook/[credentialId]/route';
import { uid } from './fixtures';
import { makeAssignment, makeOrder, makeRestaurant, makeRider } from './rider-fixtures';
import { signedEvent, startFakeRazorpay, type FakeRazorpay } from './rzp-fake';

let rzp: FakeRazorpay;
beforeAll(async () => {
  rzp = await startFakeRazorpay();
  await prisma.user.create({ data: { role: 'SUPER_ADMIN', email: 'staff@test.invalid' } });
});
afterAll(() => rzp.close());
beforeEach(() => {
  rzp.recover();
  h.emails.mockClear();
});

const LINK = 'GET /payment_links/:id';
const CANCEL = 'POST /payment_links/:id/cancel';

/** A rider at the door of a ₹300 cash order. The restaurant has its own Razorpay account. */
async function door(o: { page?: boolean } = {}) {
  const { owner, restaurant, branch } = await makeRestaurant();
  const tag = uid();
  await prisma.user.update({ where: { id: owner.id }, data: { email: `own-${tag}@test.invalid` } });
  rzp.addKey(`rzp_test_${tag}`, `s-${tag}`);
  await saveRazorpayKeys(restaurant.id, { keyId: `rzp_test_${tag}`, keySecret: `s-${tag}`, webhookSecret: `w-${tag}` }, {});
  const { user, profile } = await makeRider();
  const { order } = await makeOrder(branch.id, { status: 'OUT_FOR_DELIVERY', total: 300 });
  await prisma.codCollection.create({ data: { orderId: order.id, riderId: profile.id, amountToCollect: 300 } });
  const a = await makeAssignment({ orderId: order.id, riderId: profile.id, status: 'PICKED_UP', earningsAmt: 60, baseEarningsAmt: 60 });
  h.session = { user: { id: user.id, role: 'RIDER' } };

  const ctx = () => ({ params: Promise.resolve({ id: a.id }) });
  const post = (body: object = {}) => new Request('http://x/', { method: 'POST', body: JSON.stringify(body) }) as never;
  const read = async (r: Response) => ({ status: r.status, body: await r.json() });
  const open = async () => (await (await doorPay(post(), ctx())).json()).payment.providerOrderId as string;
  const d = {
    restaurant, owner: `own-${tag}@test.invalid`, orderId: order.id, assignmentId: a.id, riderId: profile.id, user, open,
    link: '',
    takeCash: async () => read(await cashRoute(post(), ctx())),
    deliver: async (otp = '4821') => read(await deliverRoute(post({ otp }), ctx())),
    poll: async () => (await doorStatus(new Request('http://x/') as never, ctx())).json(),
    hook: (pay: object, id?: string) => {
      const { body, headers } = signedEvent('payment_link.paid', { payment_link: { id: d.link, status: 'paid' }, payment: pay }, `w-${tag}`, id);
      return webhookRoute(new Request('http://x', { method: 'POST', body, headers }), { params: Promise.resolve({ credentialId: restaurant.id }) });
    },
    cod: () => prisma.codCollection.findUniqueOrThrow({ where: { orderId: order.id } }),
    cash: async () => Number((await d.cod()).amountCollected ?? 0),
    inHand: () => codCashInHand(prisma, profile.id),
    online: () => prisma.payment.findMany({ where: { orderId: order.id, providerName: { not: 'cod' } }, orderBy: { createdAt: 'asc' } }),
    status: async () => (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    /** Time passes: the rider has had time to read the message. */
    readIt: () => prisma.$executeRaw`UPDATE "CodCollection" SET "updatedAt" = "updatedAt" - interval '10 seconds' WHERE "orderId" = ${order.id}`,
  };
  if (o.page !== false) d.link = await open();
  return d;
}
const alerts = () => h.emails.mock.calls.map(([m]) => m).filter((m) => /Refund due/.test(m.subject));

describe('take cash instead', () => {
  it('closes the page before the rider is told to take cash; a second tap says the same', async () => {
    const d = await door();
    const [one, two] = await Promise.all([d.takeCash(), d.takeCash()]);
    expect([one.body.state, two.body.state].filter((s) => s !== 'CASH' && s !== 'UNSURE')).toEqual([]);
    expect((await d.takeCash()).body).toMatchObject({ state: 'CASH', message: expect.stringContaining('300') });
    expect(rzp.link(d.link).status).toBe('cancelled');
    expect((await d.deliver()).status).toBe(200);
    expect(await d.inHand()).toBe(300);
    expect(alerts()).toEqual([]);
  });

  it('already paid: says so, closes the cash record, and the delivery needs no second tap', async () => {
    const d = await door();
    rzp.payLink(d.link);
    expect((await d.takeCash()).body.state).toBe('PAID');
    await d.readIt();
    expect((await d.deliver()).status).toBe(200);
    expect(await d.cod()).toMatchObject({ status: 'COLLECTED' });
    expect(await d.inHand()).toBe(0);
    expect(alerts()).toEqual([]);
  });

  it('paid in the moment the page is being closed: says paid', async () => {
    const d = await door();
    const done = d.takeCash();
    rzp.payLink(d.link);
    expect((await done).body.state).toBe('PAID');
  });

  it('Razorpay unreachable: never claims that the page is closed, and closes it on the next tap', async () => {
    const d = await door();
    rzp.fail(LINK, 'drop', 5);
    const { body } = await d.takeCash();
    expect(body).toMatchObject({ state: 'UNSURE', message: expect.stringMatching(/may still pay/) });
    expect(rzp.link(d.link).status).toBe('created');
    rzp.recover();
    rzp.fail(CANCEL, '500', 5);
    expect((await d.takeCash()).body.state).toBe('UNSURE');
    rzp.recover();
    rzp.fail(CANCEL, 'accept-then-drop'); // closed, but the answer was lost
    expect((await d.takeCash()).body.state).toBe('CASH');
  });

  it('a payment still with the bank: do not take cash yet, and the page is left alone', async () => {
    const d = await door();
    rzp.allowCapture(false);
    rzp.payLink(d.link, { status: 'authorized' });
    expect((await d.takeCash()).body.state).toBe('UNSURE');
    rzp.allowCapture(true);
    expect((await d.takeCash()).body.state).toBe('PAID');
  });

  it('the customer changes their mind again: a new page, paid, no cash', async () => {
    const d = await door();
    await d.takeCash();
    d.link = await d.open();
    await d.hook(rzp.payLink(d.link));
    expect(await d.poll()).toMatchObject({ state: 'COMPLETED' });
    await d.readIt();
    expect((await d.deliver()).status).toBe(200);
    expect(await d.inHand()).toBe(0);
    expect(alerts()).toEqual([]);
  });

  it('another rider, and a rider who lost the order, change nothing', async () => {
    const d = await door();
    const next = await makeRider();
    h.session = { user: { id: next.user.id, role: 'RIDER' } };
    expect((await cashRoute(new Request('http://x/', { method: 'POST' }) as never, { params: Promise.resolve({ id: d.assignmentId }) })).status).toBe(404);
    expect(rzp.link(d.link).status).toBe('created');
  });

  it('after a reassignment the new rider starts fresh: a payment closes the record without cash', async () => {
    const d = await door();
    await d.takeCash();
    const next = await makeRider();
    await prisma.riderAssignment.update({ where: { id: d.assignmentId }, data: { riderId: next.profile.id } });
    await prisma.$transaction((tx) => ensureCodCollection(tx, d.orderId, next.profile.id));
    h.session = { user: { id: next.user.id, role: 'RIDER' } };
    d.link = await d.open();
    await d.hook(rzp.payLink(d.link));
    await d.readIt();
    expect((await d.deliver()).body.reason).toBe('cash-paid');
    await d.readIt();
    expect((await d.deliver()).status).toBe(200);
    expect(await codCashInHand(prisma, next.profile.id)).toBe(0);
    expect(await d.inHand()).toBe(0);
  });
});

describe('confirm delivery from an app without the button', () => {
  it('closes the open page, then records the cash', async () => {
    const d = await door();
    expect((await d.deliver()).status).toBe(200);
    expect(rzp.link(d.link).status).toBe('cancelled');
    expect(await d.inHand()).toBe(300);
  });

  it('a wrong code does not touch the page', async () => {
    const d = await door();
    expect((await d.deliver('0000')).status).toBe(400);
    expect(rzp.link(d.link).status).toBe('created');
  });

  it('paid online meanwhile: the rider is told to give the cash back before the delivery is confirmed', async () => {
    const d = await door();
    await d.hook(rzp.payLink(d.link));
    const first = await d.deliver();
    expect(first).toMatchObject({ status: 409, body: { reason: 'cash-paid', message: expect.stringMatching(/give it back/) } });
    expect(await d.status()).toBe('OUT_FOR_DELIVERY');
    expect((await d.deliver()).status, 'the app repeating a lost answer').toBe(409);
    await d.readIt();
    expect((await d.deliver()).status).toBe(200);
    expect(await d.inHand()).toBe(0);
    expect(await prisma.riderAssignment.findUniqueOrThrow({ where: { id: d.assignmentId } })).toMatchObject({ deliveryOtpAttempts: 0 });
  });

  it('Razorpay unreachable: one warning, then the cash is recorded; a payment that still arrives raises one alert', async () => {
    const d = await door();
    rzp.fail(LINK, 'drop', 50);
    expect(await d.deliver()).toMatchObject({ status: 409, body: { reason: 'cash-unsure' } });
    await d.readIt();
    expect((await d.deliver()).status).toBe(200);
    expect(await d.inHand()).toBe(300);
    rzp.recover();

    const pay = rzp.payLink(d.link);
    for (const id of ['evt_a', 'evt_a', 'evt_b']) await d.hook(pay, `${id}${d.orderId}`);
    expect((await d.online()).map((p) => [p.status, Number(p.amount), p.extraCapturedAt])).toEqual([['CAPTURED', 300, null]]);
    expect(await d.inHand()).toBe(300);
    expect((await d.cod()).notes!.match(/also paid online/g)).toHaveLength(1);
    const told = alerts().map((m) => m.to);
    expect(told).toEqual(expect.arrayContaining([d.owner, 'staff@test.invalid']));
    expect(new Set(told).size, 'one alert each').toBe(told.length);
    expect((await razorpayAttention(d.restaurant.id)).paidCashToo).toBe(1);
    await prisma.$executeRaw`UPDATE "Payment" SET "updatedAt" = now() - interval '2 days' WHERE "orderId" = ${d.orderId}`;
    await runRazorpaySweep();
    expect(await prisma.refund.count({ where: { orderId: d.orderId } }), 'nothing is refunded by itself').toBe(0);
    await prisma.codCollection.update({ where: { orderId: d.orderId }, data: { status: 'WAIVED' } }); // cash handed back
    expect((await razorpayAttention(d.restaurant.id)).paidCashToo).toBe(0);
  });

  it('an order nobody tried to pay online asks Razorpay nothing', async () => {
    const d = await door({ page: false });
    const before = rzp.calls.length;
    expect((await d.deliver()).status).toBe(200);
    expect(rzp.calls.length).toBe(before);
    expect(await d.inHand()).toBe(300);
  });
});

describe('at the same moment', () => {
  it('webhook and deliver: the rider is told about the payment, or the cash is recorded and people are told', async () => {
    for (let i = 0; i < 8; i++) {
      const d = await door();
      h.emails.mockClear();
      const pay = rzp.payLink(d.link);
      const [, r] = await Promise.all([d.hook(pay), d.deliver(), d.hook(pay, `evt_again${d.orderId}`)]);
      expect(r).toMatchObject({ status: 409, body: { reason: expect.stringMatching(/cash-(paid|unsure)/) } });
      expect((await d.online())[0]!.status).toBe('CAPTURED');
      expect(await d.cash()).toBe(0);
    }
  });

  it('payment lands between the last check and the hand-over: cash and payment both stay recorded', async () => {
    const d = await door();
    rzp.fail(LINK, 'drop', 50);
    await d.deliver();
    await d.readIt();
    // The rider has read the warning and confirms; the cash record is held until that request waits for it.
    let delivered!: ReturnType<typeof d.deliver>;
    const waiting = async () => (await prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)[0]!.n;
    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "CodCollection" WHERE "orderId" = ${d.orderId} FOR UPDATE`;
        delivered = d.deliver();
        for (let i = 0; i < 100 && !(await waiting()); i++) await new Promise((r) => setTimeout(r, 50));
      },
      { timeout: 30_000 },
    );
    rzp.recover();
    await Promise.all([delivered, d.hook(rzp.payLink(d.link))]);
    expect((await delivered).status).toBe(200);
    expect((await d.online())[0]!.status).toBe('CAPTURED');
    expect(await d.inHand()).toBe(300);
    expect(alerts().length).toBeGreaterThan(0);
  });

  it('two confirmations: one delivery, one amount of cash', async () => {
    const d = await door();
    const rs = await Promise.all([d.deliver(), d.deliver()]);
    if (rs.some((r) => r.status !== 200)) await d.readIt();
    expect((await d.deliver()).status).toBe(200);
    expect(await d.inHand()).toBe(300);
    expect(Number((await prisma.riderProfile.findUniqueOrThrow({ where: { id: d.riderId } })).totalEarnings)).toBe(60);
  });
});

describe('PhonePe page (it cannot be closed, it ends by itself)', () => {
  const phonePePage = async () => {
    const d = await door({ page: false });
    await prisma.payment.create({ data: { orderId: d.orderId, method: 'PHONEPE', status: 'PENDING', amount: 300, providerName: 'phonepe', providerRef: `${d.orderId}-1` } });
    return d;
  };
  const says = (state: string) => phonepe.getOrderStatus.mockResolvedValue({ orderId: 'OMO1', state, amount: 30000, paymentDetails: [], raw: {} });

  it('open: not sure; ended: take cash; paid: no cash', async () => {
    const d = await phonePePage();
    says('PENDING');
    expect((await d.takeCash()).body.state).toBe('UNSURE');
    says('FAILED');
    expect((await d.takeCash()).body.state).toBe('CASH');
    const e = await phonePePage();
    says('COMPLETED');
    expect((await e.takeCash()).body.state).toBe('PAID');
    expect(await e.cash()).toBe(0);
  });

  it('paid after the cash was taken: both recorded, people told', async () => {
    const d = await phonePePage();
    says('PENDING');
    await d.takeCash();
    await d.readIt();
    expect((await d.deliver()).status).toBe(200);
    says('COMPLETED');
    await d.poll();
    expect(await d.inHand()).toBe(300);
    expect((await d.online())[0]!.status).toBe('CAPTURED');
    expect(alerts().map((m) => m.to)).toContain(d.owner);
  });
});

describe('giving one of the two payments back', () => {
  /** Delivered for cash, then the online payment arrived as well. */
  async function paidBoth() {
    const d = await door();
    rzp.fail(LINK, 'drop', 50);
    await d.deliver();
    await d.readIt();
    await d.deliver();
    rzp.recover();
    await d.hook(rzp.payLink(d.link));
    const customer = (await prisma.order.findUniqueOrThrow({ where: { id: d.orderId } })).customerId;
    const loyalty = await prisma.loyaltyAccount.upsert({ where: { userId: customer }, update: { pointsBalance: 30 }, create: { userId: customer, pointsBalance: 30 } });
    await prisma.loyaltyTransaction.deleteMany({ where: { orderId: d.orderId } });
    await prisma.loyaltyTransaction.create({ data: { accountId: loyalty.id, orderId: d.orderId, type: 'EARN', points: 30 } });
    return {
      ...d,
      give: (amount: number, destination: 'ORIGINAL_PAYMENT' | 'WALLET' = 'ORIGINAL_PAYMENT') => refundOrder({ orderId: d.orderId, amount, destination, actorId: null } as never),
      points: async () => (await prisma.loyaltyAccount.findUniqueOrThrow({ where: { id: loyalty.id } })).pointsBalance,
      line: async () => settlementLineOf(await prisma.order.findUniqueOrThrow({ where: { id: d.orderId }, select: SETTLEMENT_ORDER_SELECT }), { commissionPct: 15, paymentFeePct: 2 }),
    };
  }

  it('online back: the order stays delivered, keeps its points and settles as cash; more than that is a refund', async () => {
    const d = await paidBoth();
    const plain = await door({ page: false });
    await plain.deliver();
    const cashLine = settlementLineOf(await prisma.order.findUniqueOrThrow({ where: { id: plain.orderId }, select: SETTLEMENT_ORDER_SELECT }), { commissionPct: 15, paymentFeePct: 2 });

    await d.give(100);
    expect(await d.status()).toBe('DELIVERED');
    await d.give(200);
    await runRazorpaySweep();
    expect((await d.online())[0]!.status).toBe('REFUNDED');
    expect(await d.status()).toBe('DELIVERED');
    expect(await d.points()).toBe(30);
    expect(await d.inHand(), 'the rider still owes the cash').toBe(300);
    const { payout, payoutHeld, collectedByMerchant, refunded } = await d.line();
    expect({ payout, payoutHeld, collectedByMerchant, refunded }).toEqual({
      payout: cashLine.payout, payoutHeld: cashLine.payoutHeld, collectedByMerchant: cashLine.collectedByMerchant, refunded: 0,
    });

    await expect(d.give(301, 'WALLET')).rejects.toThrow(/300\.00 left/);
    await d.give(300, 'WALLET'); // now the order itself is refunded
    expect(await d.status()).toBe('REFUNDED');
    expect(await d.points()).toBe(0);
    await expect(d.give(1, 'WALLET')).rejects.toThrow(/REFUNDED/);
  });

  it('one online payment is never returned twice, also when two people press at once', async () => {
    const d = await paidBoth();
    const rs = await Promise.allSettled([d.give(300), d.give(300)]);
    expect(rs.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await d.status()).toBe('DELIVERED');
  });

  it('waive: refused while the kept cash pays for the order, allowed before and after', async () => {
    const waive = async (orderId: string) => {
      h.session = { user: { id: 'staff', role: 'SUPER_ADMIN' } };
      const { id } = await prisma.codCollection.findUniqueOrThrow({ where: { orderId } });
      return (await waiveRoute(new Request('http://x/', { method: 'POST', body: '{}' }) as never, { params: Promise.resolve({ id }) })).status;
    };
    const d = await paidBoth();
    await d.give(300);
    const { payoutHeld } = await d.line();
    expect(await waive(d.orderId)).toBe(409);
    expect(await d.line()).toMatchObject({ payoutHeld });
    await d.give(300, 'WALLET');
    expect(await waive(d.orderId)).toBe(200);
    expect(await waive((await paidBoth()).orderId)).toBe(200);
  });

  it('cash handed back and waived: a refund of the online payment is a refund of the order', async () => {
    const d = await paidBoth();
    await prisma.codCollection.update({ where: { orderId: d.orderId }, data: { status: 'WAIVED' } });
    await d.give(300);
    expect(await d.status()).toBe('REFUNDED');
    expect(await d.points()).toBe(0);
    await expect(d.give(1, 'WALLET')).rejects.toThrow(/REFUNDED/);
  });

  it('PhonePe: returning the online payment leaves the order delivered, a normal one is refunded', async () => {
    const run = async (cash: number) => {
      const d = await door({ page: false });
      await d.deliver();
      await prisma.codCollection.update({ where: { orderId: d.orderId }, data: { amountCollected: cash } });
      const p = await prisma.payment.create({ data: { orderId: d.orderId, method: 'PHONEPE', status: 'CAPTURED', amount: 300, providerName: 'phonepe', providerRef: `${d.orderId}-1` } });
      const r = await prisma.refund.create({ data: { orderId: d.orderId, paymentId: p.id, amount: 300, destination: 'ORIGINAL_PAYMENT', status: 'PENDING', providerRef: `rf-${d.orderId}` } });
      await reconcilePhonePeRefund(r.id, { statusOverride: { state: 'COMPLETED' } });
      expect((await prisma.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('REFUNDED');
      return d.status();
    };
    expect(await run(300)).toBe('DELIVERED');
    expect(await run(0)).toBe('REFUNDED');
  });
});
