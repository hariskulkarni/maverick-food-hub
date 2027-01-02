/** The staff app decides what to offer for an order with its own copy of the website's rules: both must always agree. */
import { describe, expect, it } from 'vitest';
import { OrderStatus } from '@prisma/client';
import * as app from '../../../admin-native/lib/orders';
import { pagePoints, savedPaper, type SavedPrinter } from '../../../admin-native/lib/receipts';
import { completionAction, hasRider, isCancelledStatus, needsRider, OWN_DELIVERY_CONFIRM } from '@/lib/order-actions';
import { moneyNeverArrived, orderPaymentState, PAYMENT_STATE_LABEL } from '@/lib/checkout-helpers';
import { isBeforeCooking, isCooking, PREP_CHOICES } from '@/lib/prep-time';
import { customerStatusLabel, isTestCode, STATUS_LABELS, stepStatus } from '@/lib/utils';
import { PAPER } from '@/lib/kot-ticket';
import { ACTIVE_BOARD_STATUSES } from '@/server/staff-orders';
import { staffTransitionError } from '@/app/api/admin/orders/_staff-transition';

const STATUSES = Object.values(OrderStatus);
const TYPES = ['DELIVERY', 'PICKUP', 'DINE_IN'] as const;
const LEGS = [null, 'PENDING', 'ACCEPTED', 'REJECTED', 'PICKED_UP', 'DELIVERED', 'CANCELLED'] as const;
const order = (o: Partial<app.Order> = {}): app.Order => ({
  id: 'o1', code: 'ORD-1', branchId: 'b1', status: 'RECEIVED', placedAt: '2027-01-01T10:00:00Z', fulfillmentType: 'DELIVERY', paymentMethod: 'COD',
  subtotal: '200', total: '200', items: [{ id: 'i1', name: 'Biryani', quantity: 1, unitPrice: '200' }], customer: { name: 'Asha', phone: '000' }, ...o,
});

describe('same rules as the website', () => {
  it('statuses, steps, riders and cooking time', () => {
    expect(app.STATUS_LABELS).toEqual(STATUS_LABELS);
    expect(app.PREP_CHOICES).toEqual(PREP_CHOICES);
    expect(app.OWN_DELIVERY_CONFIRM).toBe(OWN_DELIVERY_CONFIRM);
    expect(app.isTestOrder({ code: 'TEST-1' })).toBe(isTestCode('TEST-1'));
    for (const status of STATUSES) for (const fulfillmentType of TYPES) for (const leg of LEGS) {
      const o = order({ status, fulfillmentType, assignment: leg && { status: leg } });
      expect(app.statusLabel(status, fulfillmentType)).toBe(customerStatusLabel(status, fulfillmentType));
      expect([app.needsRider(o), app.hasRider(o)]).toEqual([needsRider(o), hasRider(o)]);
      if (hasRider(o)) expect(app.canChooseRider(o)).toBe(false); // changing a rider is for the super admin
      if (status === 'READY') expect(app.nextStep(o)?.to).toBe(completionAction(o)?.next);
      for (const scheduledFor of [null, '2027-01-01T12:00:00Z']) {
        expect([app.isBeforeCooking({ status, scheduledFor }), app.isCooking({ status, scheduledFor })]).toEqual([isBeforeCooking({ status, scheduledFor }), isCooking({ status, scheduledFor })]);
      }
    }
  });

  it('never offers a step or a cancellation that the server refuses to a restaurant admin', () => {
    for (const status of STATUSES) for (const fulfillmentType of TYPES) for (const leg of LEGS) {
      const o = order({ status, fulfillmentType, assignment: leg && { status: leg } });
      const allowed = (next: OrderStatus) => staffTransitionError(o as never, next, 'ADMIN');
      const step = app.nextStep(o);
      if (step && step.to !== 'FOOD_READY') expect(allowed(step.to)).toBeNull();
      if (app.canReject(o) || app.canCancel(o)) expect(allowed('CANCELLED_BY_RESTAURANT')).toBeNull();
    }
  });

  it('what was paid', () => {
    for (const status of STATUSES) for (const paymentMethod of ['COD', 'RAZORPAY', 'PHONEPE', 'WALLET']) for (const paid of [null, 'PENDING', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'REFUNDED']) {
      const o = { status, paymentMethod, payments: paid ? [{ status: paid, method: 'RAZORPAY' }] : [] };
      expect(app.paymentState(o)).toBe(orderPaymentState(o));
      expect(app.moneyNeverArrived(o)).toBe(moneyNeverArrived(o));
      expect(app.PAYMENT_LABEL[app.paymentState(o)]).toBe(PAYMENT_STATE_LABEL[orderPaymentState(o)]);
    }
  });

  it('the groups of the board', () => {
    const inGroup = (id: app.GroupId) => STATUSES.filter((status) => app.GROUPS.find((g) => g.id === id)!.match(order({ status })));
    expect(inGroup('ACTIVE').sort()).toEqual([...ACTIVE_BOARD_STATUSES].sort());
    expect(inGroup('OUT')).toEqual(STATUSES.filter((s) => stepStatus(s) === 'OUT_FOR_DELIVERY'));
    expect(inGroup('CANCELLED')).toEqual(STATUSES.filter(isCancelledStatus));
    expect(inGroup('PREPARING').sort()).toEqual(['ACCEPTED', 'PREPARING', 'READY']);
    expect(inGroup('ALL')).toEqual(STATUSES);
  });
});

describe('the board', () => {
  it('shows new orders first, the longest waiting on top, then the newest', () => {
    const at = (id: string, status: string, hour: string) => order({ id, status, placedAt: `2027-01-01T${hour}:00:00Z` });
    expect(app.sortBoard([at('a', 'PREPARING', '08'), at('b', 'RECEIVED', '11'), at('c', 'READY', '09'), at('d', 'RECEIVED', '10')]).map((o) => o.id)).toEqual(['d', 'b', 'c', 'a']);
  });
  it('filters by branch, type and payment, and finds a dish, a name or a code', () => {
    const list = [order({ id: 'a' }), order({ id: 'b', branchId: 'b2', fulfillmentType: 'PICKUP', paymentMethod: 'RAZORPAY', payments: [{ status: 'CAPTURED', method: 'RAZORPAY' }], customer: { name: null, phone: null } })];
    const ids = (f: Partial<app.Filters>, text = '') => app.search(list, { ...app.NO_FILTERS, ...f }, text).map((o) => o.id);
    expect(ids({})).toEqual(['a', 'b']);
    expect(ids({ branch: 'b2' })).toEqual(['b']);
    expect(ids({ type: 'DELIVERY' })).toEqual(['a']);
    expect(ids({ payment: 'ONLINE' })).toEqual(['b']);
    expect(ids({}, ' asha ')).toEqual(['a']);
    expect(ids({}, 'biry')).toEqual(['a', 'b']);
    expect(ids({ type: 'PICKUP' }, 'asha')).toEqual([]);
  });
  it('times: waiting, late and paused until', () => {
    expect([app.timerText(-5), app.timerText(249_000), app.timerText(3_849_000)]).toEqual(['0:00', '4:09', '1:04:09']);
    const due = { status: 'PREPARING', estimatedReadyAt: '2027-01-01T10:00:00Z' };
    const t = Date.parse(due.estimatedReadyAt);
    expect([app.isLate(due, t - 1), app.isLate(due, t), app.isLate({ ...due, status: 'READY' }, t)]).toEqual([false, true, false]);
    expect(app.pausedText(null)).toBe('This restaurant has paused orders for now. Please check back later.');
    expect(app.pausedText(30, t)).toMatch(/Back at 4:00\s?pm\.$/i); // 10:30 UTC
  });
  it('says what is refunded before a cancellation', () => {
    expect(app.refundText(order({ total: '540.50', paymentMethod: 'RAZORPAY', payments: [{ status: 'CAPTURED', method: 'RAZORPAY' }] }))).toContain('₹540.50');
    expect(app.refundText(order())).toContain('cash order');
  });
});

describe('printing', () => {
  const p = (o: Partial<SavedPrinter>): SavedPrinter => ({ branchId: 'b1', kitchen: true, bill: false, kitchenDefault: false, billDefault: false, paper: '80', copies: 1, ...o });
  it('uses the paper and copies of the branch printer, else the ticket settings', () => {
    expect(savedPaper([], 'b1', 'kot')).toBe('');
    expect(savedPaper([p({ branchId: 'b2' })], 'b1', 'kot')).toBe('');
    expect(savedPaper([p({}), p({ kitchenDefault: true, paper: '58', copies: 2 })], 'b1', 'kot')).toBe('&paper=58&copies=2');
    expect(savedPaper([p({})], 'b1', 'bill')).toBe('');
  });
  it('knows the page from the ticket itself', () => {
    const width = (k: keyof typeof PAPER) => pagePoints(`body{max-width:${PAPER[k].width}px}`).width;
    expect([width('58'), width('80'), width('A4')]).toEqual([164, 227, 595]);
  });
});
