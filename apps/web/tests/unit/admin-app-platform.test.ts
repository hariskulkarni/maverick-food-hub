/** The staff app's platform screens decide with their own copy of the website's rules: both must always agree. */
import { describe, expect, it } from 'vitest';
import { OrderStatus } from '@prisma/client';
import * as app from '../../../admin-native/components/platform/rules';
import { resultText } from '@/lib/refund-options';

const r = (status: string, approvedAt: string | null = null, deletedAt: string | null = null) => ({ status, approvedAt, deletedAt });
const can = { manage: true, request: false };
const assistant = { manage: false, request: true };

describe('orders', () => {
  it('uses only states that exist', () => {
    for (const s of app.ORDER_STATUSES) expect(Object.values(OrderStatus)).toContain(s);
  });
  it('never offers Mark delivered on a closed order', () => {
    for (const s of Object.values(OrderStatus)) if (app.isClosed(s)) expect(app.canMarkDelivered(s), s).toBe(false);
    expect([app.isClosed('CANCELLED_BY_ADMIN'), app.isClosed('REFUNDED'), app.isClosed('DELIVERY_FAILED')]).toEqual([true, true, false]);
  });
  it('asks for a day or a longer time, and only for the filters in use', () => {
    expect(app.ordersPath(app.ALL_ORDERS, ' ', 30)).toBe('/api/app/admin/platform/orders?take=30&period=30d');
    expect(app.ordersPath({ ...app.ALL_ORDERS, status: 'READY', day: '2027-01-01' }, 'a&b', 60)).toBe('/api/app/admin/platform/orders?take=60&q=a%26b&status=READY&day=2027-01-01');
  });
  it('reads a day as people in India write it', () => {
    expect([app.readDay('31/12/2026'), app.readDay('1-1-27'), app.readDay('31/02/2026'), app.readDay('soon')]).toEqual(['2026-12-31', '2027-01-01', null, null]);
  });
});

describe('refunds', () => {
  it('accepts rupees up to what is left and nothing else', () => {
    expect(['150', '0.5', ' 99.99 ', '150.01', '0', '-5', '1e2', '1.234', ''].map((t) => app.readAmount(t, 150))).toEqual([150, 0.5, 99.99, null, null, null, null, null, null]);
  });
  it('never calls an unfinished refund done', () => {
    expect(app.refundState('PENDING', false).label).toBe('Sent, waiting for confirmation');
    expect(app.refundState('PENDING', true).label).toBe('Waiting for the bank refund');
  });
  it('says the result in the words of the website', () => {
    for (const status of ['COMPLETED', 'FAILED', 'PENDING']) for (const to of ['WALLET', 'ORIGINAL_PAYMENT'] as const) expect(app.resultText(status, to, '₹50')).toBe(resultText(status, to, '₹50'));
  });
});

describe('restaurants', () => {
  it('offers the steps of the website', () => {
    expect(app.restaurantActions(r('PENDING'), can)).toEqual(['approve', 'reject', 'archive']);
    expect(app.restaurantActions(r('PENDING', '2027-01-01'), can)).toEqual(['goLive', 'reject', 'archive']);
    expect(app.restaurantActions(r('REJECTED'), can)).toEqual(['approve', 'archive']);
    expect(app.restaurantActions(r('ACTIVE'), can)).toEqual(['suspend', 'archive']);
    expect(app.restaurantActions(r('SUSPENDED'), can)).toEqual(['reactivate', 'archive']);
    expect(app.restaurantActions(r('SUSPENDED', null, '2027-01-01'), can)).toEqual(['restore']);
  });
  it('lets an assistant ask for a suspend or an archive only, and others for nothing', () => {
    for (const s of ['PENDING', 'ACTIVE', 'SUSPENDED', 'REJECTED']) for (const a of app.restaurantActions(r(s), assistant)) expect(['suspend', 'archive']).toContain(a);
    expect(app.restaurantActions(r('ACTIVE', null, '2027-01-01'), assistant)).toEqual([]);
    expect(app.restaurantActions(r('ACTIVE'), { manage: false, request: false })).toEqual([]);
  });
  it('tells the team when nothing reached the owner', () => {
    expect(app.ownerNoticeText({ email: null, sms: null }).reached).toBe(false);
    expect(app.ownerNoticeText({ email: { to: 'x', sent: false, error: 'off' }, sms: { to: 'y', sent: true } })).toEqual({ reached: true, text: 'Email to x NOT sent (off). SMS sent to y.' });
  });
});

it('alerts: the worst first, then the longest waiting', () => {
  const a = (id: string, severity: app.Severity, createdAt: string) => ({ id, severity, createdAt }) as app.Alert;
  expect(app.sortAlerts([a('1', 'LOW', '2027-01-01'), a('2', 'CRITICAL', '2027-01-02'), a('3', 'CRITICAL', '2027-01-01')]).map((x) => x.id)).toEqual(['3', '2', '1']);
});
