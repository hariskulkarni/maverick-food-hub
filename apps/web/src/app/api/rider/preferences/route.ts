/**
 * /api/rider/preferences
 *
 * GET   — the rider's dispatch preferences. The row is created with defaults
 *         (via upsert) the first time it's read, so the app always gets a row.
 * PATCH — update any subset of { autoAccept, maxBatchSize, notifyRadiusKm,
 *         preferredZones, breakMode, breakUntil }. Setting breakMode=true with a
 *         breakUntil stores it; setting breakMode=false clears breakUntil.
 *
 * One RiderPreferences row per rider (riderId is @unique).
 */
import { auth } from '@/server/rider-auth';
import { prisma } from '@/server/db';
import { onBreak, saveRiderPreferences } from '@/server/rider-preferences';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function serialize(p: {
  autoAccept: boolean;
  maxBatchSize: number;
  notifyRadiusKm: number;
  preferredZones: string[];
  breakMode: boolean;
  breakUntil: Date | null;
  emergencyPhone: string | null;
  preferredLanguage: string | null;
  updatedAt: Date;
}) {
  return {
    autoAccept: p.autoAccept,
    maxBatchSize: p.maxBatchSize,
    notifyRadiusKm: p.notifyRadiusKm,
    preferredZones: p.preferredZones,
    breakMode: onBreak(p), // a break that ran out reads as over
    breakUntil: onBreak(p) && p.breakUntil ? p.breakUntil.toISOString() : null,
    emergencyPhone: p.emergencyPhone ?? null,
    preferredLanguage: p.preferredLanguage ?? 'en',
    updatedAt: p.updatedAt.toISOString(),
  };
}

export async function GET() {
  const session = await auth();
  if (session?.user.role !== 'RIDER') return new Response('Forbidden', { status: 403 });

  const profile = await prisma.riderProfile.findUnique({
    where: { userId: session.user.id },
    select: { id: true },
  });
  if (!profile) return new Response('No rider profile', { status: 404 });

  const prefs = await saveRiderPreferences(profile.id);

  return Response.json({ preferences: serialize(prefs) });
}

export async function PATCH(req: Request) {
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

  const data: {
    autoAccept?: boolean;
    maxBatchSize?: number;
    notifyRadiusKm?: number;
    preferredZones?: string[];
    breakMode?: boolean;
    breakUntil?: Date | null;
    emergencyPhone?: string | null;
    preferredLanguage?: string;
  } = {};

  if (b.autoAccept !== undefined) {
    data.autoAccept = b.autoAccept === true;
  }

  if (b.maxBatchSize !== undefined) {
    const n = Number(b.maxBatchSize);
    if (!Number.isInteger(n) || n < 1 || n > 3) {
      return Response.json({ error: 'Choose 1, 2 or 3 orders per trip.' }, { status: 400 });
    }
    data.maxBatchSize = n;
  }

  if (b.notifyRadiusKm !== undefined) {
    const n = Number(b.notifyRadiusKm);
    if (!Number.isFinite(n) || n <= 0 || n > 25) {
      return Response.json(
        { error: 'Choose a distance above 0 km and up to 25 km.' },
        { status: 400 }
      );
    }
    data.notifyRadiusKm = n;
  }

  if (b.preferredZones !== undefined) {
    if (!Array.isArray(b.preferredZones)) {
      return Response.json({ error: 'Your preferred zones could not be read. Choose them again.' }, { status: 400 });
    }
    data.preferredZones = b.preferredZones
      .filter((z): z is string => typeof z === 'string')
      .map((z) => z.trim())
      .filter((z) => z.length > 0);
  }

  // Break mode: when turned on we keep the supplied breakUntil; when turned off
  // we always clear breakUntil so a stale timestamp can't linger.
  if (b.breakMode !== undefined) {
    const on = b.breakMode === true;
    data.breakMode = on;
    if (on) {
      if (b.breakUntil !== undefined && b.breakUntil !== null) {
        const until = new Date(b.breakUntil as string);
        if (Number.isNaN(until.getTime())) {
          return Response.json({ error: 'The break end time is not valid. Choose your break again.' }, { status: 400 });
        }
        data.breakUntil = until;
      }
    } else {
      data.breakUntil = null;
    }
  } else if (b.breakUntil !== undefined) {
    // breakUntil supplied without a breakMode change — accept it as-is.
    if (b.breakUntil === null) {
      data.breakUntil = null;
    } else {
      const until = new Date(b.breakUntil as string);
      if (Number.isNaN(until.getTime())) {
        return Response.json({ error: 'The break end time is not valid. Choose your break again.' }, { status: 400 });
      }
      data.breakUntil = until;
    }
  }

  if (b.emergencyPhone !== undefined) {
    if (b.emergencyPhone === null || b.emergencyPhone === '') {
      data.emergencyPhone = null;
    } else {
      const ep = String(b.emergencyPhone).trim();
      if (!/^\+?[\d\s().-]{6,20}$/.test(ep)) {
        return Response.json({ error: 'Invalid emergency phone number.' }, { status: 400 });
      }
      data.emergencyPhone = ep;
    }
  }

  if (b.preferredLanguage !== undefined) {
    const lang = String(b.preferredLanguage);
    if (!['en', 'hi', 'kn', 'te'].includes(lang)) {
      return Response.json({ error: 'Unsupported language.' }, { status: 400 });
    }
    data.preferredLanguage = lang;
  }

  const prefs = await saveRiderPreferences(profile.id, data);

  return Response.json({ preferences: serialize(prefs) });
}
