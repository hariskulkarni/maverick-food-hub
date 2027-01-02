/**
 * What the admin app's order watch rings for, the same things that push-to-staff alerts about: orders nobody accepted
 * yet, orders waiting too long (escalations.ts), SOS, new table bookings and approval requests.
 * No names, phones or addresses: the phone shows this on its lock screen.
 */
import { OrderStatus, type Prisma } from '@prisma/client';
import { prisma } from '../db';
import { can } from '../permissions';
import type { OrderScope } from '../tenancy';
import { UNACCEPTED_REPEAT_MIN } from './staff-orders';
import type { AlertKind } from './staff-devices';

const DAY_MS = 24 * 3_600_000;
const MAX = 50;

export interface FeedAlert {
  /** The same as in a push about it. */
  key: string;
  /** 'session': the sign-in on this phone ends within a day (the route adds it). */
  kind: Exclude<AlertKind, 'other'> | 'session';
  /** Page of the website; the app opens its own screen for it. */
  path: string;
  code?: string;
  /** Rupees. */
  amount?: number;
  items?: number;
  branch?: string;
  people?: number;
  at: string;
  /** Ring again after this time while it is still there. */
  repeatSec?: number;
}
type Who = { role: string; scope: Pick<OrderScope, 'branchIds' | 'restaurantIds'> | null };

/** `scope`: a restaurant admin's own branches. Null for platform staff, who get what their capabilities cover. */
export async function loadAlertFeed({ role, scope }: Who, since: Date, now = new Date()): Promise<FeedAlert[]> {
  const dayAgo = new Date(+now - DAY_MS);
  const branch = { select: { name: true } } as const;
  const inBranches = { branchId: { in: scope?.branchIds ?? [] } };
  // An order forgotten for a day is a matter for people, not for an endless alarm (staff-orders.ts).
  const recent: Prisma.OrderWhereInput = { OR: [{ updatedAt: { gt: dayAgo } }, { scheduledFor: { gt: dayAgo } }] };

  const [orders, late, sos, bookings, approvals] = await Promise.all([
    scope
      ? prisma.order.findMany({
          where: { ...inBranches, status: OrderStatus.RECEIVED, ...recent },
          select: { id: true, code: true, total: true, placedAt: true, branch, items: { select: { quantity: true } } },
          orderBy: { placedAt: 'desc' },
          take: MAX,
        })
      : [],
    scope || can(role, 'ops:read')
      ? prisma.orderEscalation.findMany({
          where: {
            type: 'ORDER_NOT_ACCEPTED',
            createdAt: { gt: dayAgo },
            // Platform staff who took note help the restaurant, but only the restaurant can accept.
            status: { in: scope ? ['OPEN', 'ACKNOWLEDGED'] : ['OPEN'] },
            order: { status: OrderStatus.RECEIVED, ...(scope ? inBranches : {}) },
          },
          select: { createdAt: true, order: { select: { id: true, code: true, branch } } },
          orderBy: { createdAt: 'desc' },
          take: MAX,
        })
      : [],
    scope || can(role, 'riders:write')
      ? prisma.sosAlert.findMany({
          where: {
            status: 'ACTIVE',
            acknowledgedAt: null,
            // Like the red bar of the restaurant console: their own riders only.
            ...(scope ? { rider: { riderType: 'DEDICATED', dedicatedRestaurantId: { in: scope.restaurantIds } } } : {}),
          },
          select: { id: true, triggeredAt: true },
          orderBy: { triggeredAt: 'desc' },
          take: MAX,
        })
      : [],
    scope
      ? prisma.reservation.findMany({
          // Confirmed when the deposit is paid, so not by createdAt alone. The phone knows which ones it has shown.
          where: { ...inBranches, status: 'CONFIRMED', updatedAt: { gte: since }, createdAt: { gt: dayAgo } },
          select: { id: true, code: true, partySize: true, reservedAt: true, branch },
          orderBy: { updatedAt: 'desc' },
          take: MAX,
        })
      : [],
    !scope && can(role, 'approvals:review')
      ? prisma.approvalRequest.findMany({ where: { status: 'PENDING' }, select: { id: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: MAX })
      : [],
  ]);

  return [
    ...orders.map((o): FeedAlert => ({
      key: `order-${o.id}`, kind: 'order', path: `/admin/orders/${o.id}`, code: o.code, amount: Number(o.total),
      items: o.items.reduce((n, i) => n + i.quantity, 0), branch: o.branch.name, at: o.placedAt.toISOString(),
    })),
    ...late.map((e): FeedAlert => ({
      key: `late-${e.order.id}`, kind: 'late', path: scope ? `/admin/orders/${e.order.id}` : '/platform/live-ops', code: e.order.code,
      branch: e.order.branch.name, at: e.createdAt.toISOString(), ...(scope ? { repeatSec: UNACCEPTED_REPEAT_MIN * 60 } : {}),
    })),
    ...sos.map((s): FeedAlert => ({ key: `sos-${s.id}`, kind: 'sos', path: scope ? '/admin/safety' : '/platform/rider-sos', at: s.triggeredAt.toISOString() })),
    ...bookings.map((r): FeedAlert => ({
      key: `booking-${r.id}`, kind: 'booking', path: '/admin/reservations', code: r.code, people: r.partySize, branch: r.branch.name, at: r.reservedAt.toISOString(),
    })),
    ...approvals.map((a): FeedAlert => ({ key: `approval-${a.id}`, kind: 'approval', path: '/platform/approvals', at: a.createdAt.toISOString() })),
  ];
}
