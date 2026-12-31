import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { riderViewer } from '@/server/rider-view';

/**
 * Needs ops:read, or ADMIN of the restaurant the rider is working for now (then only since that job was
 * accepted, without points logged for another order): returns the rider's most recent GPS pings, newest first.
 * Used by the live tracking side panel to draw a breadcrumb trail.
 *   limit defaults to 50, capped at 500.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: riderId } = await params;
  const viewer = await riderViewer(riderId);
  if (viewer instanceof Response) return viewer;
  const url = new URL(req.url);
  const limitParam = Number(url.searchParams.get('limit') ?? 50);
  const limit = Math.min(500, Math.max(1, isFinite(limitParam) ? limitParam : 50));

  const own = viewer.own;
  if (own && !own.acceptedAt) return Response.json([]);

  const pings = await prisma.deliveryLocationPing.findMany({
    where: own?.acceptedAt
      ? { riderId, createdAt: { gte: own.acceptedAt }, OR: [{ orderId: own.orderId }, { orderId: null }] }
      : { riderId },
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: { id: true, lat: true, lng: true, speedKph: true, createdAt: true, orderId: true }
  });

  return Response.json(pings);
}
