/**
 * /api/telephony/call-rider/[orderId] — masked customer → rider call.
 *   GET  — { available }: whether calling through Flavrly is set up
 *   POST — rings the customer first, then bridges them to the rider. Neither
 *          side sees a number, and no response contains one.
 */
import { NextRequest } from 'next/server';
import { auth } from '@/server/auth';
import { clientIp } from '@/server/http/client-ip';
import { getTelephonyProvider } from '@/server/telephony';
import { requestRiderCall } from '@/server/telephony/masked-call';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return Response.json({ available: getTelephonyProvider() !== null }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated', message: 'Please sign in.' }, { status: 401 });
  const { orderId } = await params;
  const r = await requestRiderCall({ userId: session.user.id, orderId, ipAddress: clientIp(req.headers) });
  const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
  if ('retryAfterSec' in r && r.retryAfterSec) headers['Retry-After'] = String(r.retryAfterSec);
  return Response.json(r.body, { status: r.status, headers });
}
