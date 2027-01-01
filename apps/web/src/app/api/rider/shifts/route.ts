/**
 * /api/rider/shifts
 *
 * GET  — this rider's shifts from today onward, soonest first.
 * POST — book a new shift slot. Body: { date, startTime, endTime, zoneName? }.
 *        The date must not be in the past and endTime must be after startTime.
 *
 * `startTime` / `endTime` are "HH:MM" local strings; `date` is a calendar date
 * stored in a `@db.Date` column.
 */
import { auth } from '@/server/rider-auth';
import { prisma } from '@/server/db';
import { addDaysToKey, isDayKey, istInputToDate, istTodayKey } from '@/lib/ist';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Matches a 24-hour "HH:MM" time string. */
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function serialize(s: {
  id: string;
  date: Date;
  startTime: string;
  endTime: string;
  zoneName: string | null;
  status: string;
}) {
  return {
    id: s.id,
    date: s.date.toISOString(),
    startTime: s.startTime,
    endTime: s.endTime,
    zoneName: s.zoneName,
    status: s.status,
  };
}

/** How far ahead a shift may be booked. The apps offer the next 7 days. */
const MAX_DAYS_AHEAD = 30;

/** Parse a "YYYY-MM-DD" string into a UTC-midnight Date, or null if there is no such day (31 February). */
function parseDateOnly(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const key = value.trim().slice(0, 10);
  const d = new Date(`${key}T00:00:00.000Z`);
  return isDayKey(key) && !Number.isNaN(d.getTime()) && d.toISOString().startsWith(key) ? d : null;
}

export async function GET() {
  const session = await auth();
  if (session?.user.role !== 'RIDER') return new Response('Forbidden', { status: 403 });

  const profile = await prisma.riderProfile.findUnique({
    where: { userId: session.user.id },
    select: { id: true },
  });
  if (!profile) return new Response('No rider profile', { status: 404 });

  // Compare against UTC midnight today so a shift booked for "today" still shows.
  const todayUtc = new Date();
  todayUtc.setUTCHours(0, 0, 0, 0);

  const shifts = await prisma.riderShift.findMany({
    where: { riderId: profile.id, date: { gte: todayUtc } },
    orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
  });

  return Response.json({ shifts: shifts.map(serialize) });
}

export async function POST(req: Request) {
  const session = await auth();
  if (session?.user.role !== 'RIDER') return new Response('Forbidden', { status: 403 });

  const profile = await prisma.riderProfile.findUnique({
    where: { userId: session.user.id },
    select: { id: true },
  });
  if (!profile) return new Response('No rider profile', { status: 404 });

  let body: unknown = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const b = (body ?? {}) as Record<string, unknown>;

  const date = parseDateOnly(b.date);
  if (!date) {
    return Response.json({ error: 'A valid date (YYYY-MM-DD) is required.' }, { status: 400 });
  }

  const startTime = typeof b.startTime === 'string' ? b.startTime.trim() : '';
  const endTime = typeof b.endTime === 'string' ? b.endTime.trim() : '';
  if (!TIME_RE.test(startTime) || !TIME_RE.test(endTime)) {
    return Response.json({ error: 'startTime and endTime must be "HH:MM".' }, { status: 400 });
  }
  if (endTime <= startTime) {
    return Response.json({ error: 'End time must be after start time.' }, { status: 400 });
  }

  // Shift times are India time.
  const day = date.toISOString().slice(0, 10);
  if (istInputToDate(`${day}T${startTime}`) <= new Date()) {
    return Response.json({ error: 'Cannot book a shift in the past.' }, { status: 400 });
  }

  if (day > addDaysToKey(istTodayKey(), MAX_DAYS_AHEAD)) {
    return Response.json({ error: `You can book a shift up to ${MAX_DAYS_AHEAD} days ahead.` }, { status: 400 });
  }

  const zoneName =
    typeof b.zoneName === 'string' && b.zoneName.trim() ? b.zoneName.trim() : null;

  // P2-19: no overlapping BOOKED/active shifts on the same day ("HH:MM"
  // strings compare correctly lexicographically). Touching edges are fine.
  const clash = await prisma.riderShift.findFirst({
    where: {
      riderId: profile.id,
      date,
      status: { notIn: ['CANCELLED', 'MISSED'] },
      startTime: { lt: endTime },
      endTime: { gt: startTime },
    },
    select: { startTime: true, endTime: true },
  });
  if (clash) {
    return Response.json(
      { error: `This overlaps your ${clash.startTime}–${clash.endTime} shift that day.` },
      { status: 409 }
    );
  }

  const shift = await prisma.riderShift.create({
    data: {
      riderId: profile.id,
      date,
      startTime,
      endTime,
      zoneName,
      status: 'BOOKED',
    },
  });

  return Response.json({ shift: serialize(shift) }, { status: 201 });
}
