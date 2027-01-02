/** What the rider pages of /platform load, for the page and for the staff app. */
import { serializeIncident } from '@/app/api/platform/rider-incidents/_serializers';
import { serializeShift } from '@/app/api/platform/rider-shifts/_serializers';
import { istTodayKey } from '@/lib/ist';
import { prisma } from './db';

const RIDER = { rider: { include: { user: { select: { name: true, phone: true } } } } } as const;

/** The newest 500 shifts, and counts over all of them. */
export async function loadShiftsPage() {
  const today = new Date(istTodayKey()); // shift dates are stored as UTC midnight of the India day
  const [shifts, upcoming, completed, missed] = await Promise.all([
    prisma.riderShift.findMany({ orderBy: [{ date: 'desc' }, { startTime: 'asc' }], include: RIDER, take: 500 }),
    prisma.riderShift.count({ where: { date: { gte: today }, status: { in: ['BOOKED', 'STARTED'] } } }),
    prisma.riderShift.count({ where: { status: 'COMPLETED' } }),
    prisma.riderShift.count({ where: { status: 'MISSED' } }),
  ]);
  return { shifts: shifts.map(serializeShift), counts: { upcoming, completed, missed } };
}

/** The newest 500 incident reports, and counts over all of them. */
export async function loadIncidentsPage() {
  const [incidents, open, review, resolved] = await Promise.all([
    prisma.riderIncidentReport.findMany({ orderBy: { createdAt: 'desc' }, include: RIDER, take: 500 }),
    prisma.riderIncidentReport.count({ where: { status: 'OPEN' } }),
    prisma.riderIncidentReport.count({ where: { status: 'UNDER_REVIEW' } }),
    prisma.riderIncidentReport.count({ where: { status: { in: ['RESOLVED', 'CLOSED'] } } }),
  ]);
  return { incidents: incidents.map(serializeIncident), counts: { open, review, resolved } };
}

/** The choices of the filters on the dispatch insights page. */
export async function loadDispatchChoices() {
  const [restaurants, cities] = await Promise.all([
    prisma.restaurant.findMany({
      where: { deletedAt: null, status: 'ACTIVE', id: { not: '__platform__' } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
      take: 500,
    }),
    prisma.branch.findMany({ where: { isActive: true }, distinct: ['city'], select: { city: true }, orderBy: { city: 'asc' }, take: 200 }),
  ]);
  return { restaurants, cities: cities.map((c) => c.city).filter(Boolean) };
}
