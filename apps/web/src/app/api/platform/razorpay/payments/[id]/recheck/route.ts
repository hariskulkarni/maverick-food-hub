import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { prisma } from '@/server/db';
import { clientIp } from '@/server/http/client-ip';
import { reconcileRazorpayPayment } from '@/server/payments/reconcile';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Ask Razorpay for the current state of one payment now, instead of waiting for the sweep. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSuperAdminApi();
  if (session instanceof Response) return session;
  const { id } = await params;
  if (!(await prisma.payment.count({ where: { id, providerName: 'razorpay' } }))) return Response.json({ error: 'Razorpay payment not found.' }, { status: 404 });
  const { state } = await reconcileRazorpayPayment(id, 'operator');
  await audit('razorpay.payment.recheck', {
    actorId: session.user.id, actorRole: session.user.role, entityType: 'Payment', entityId: id, after: { state }, ipAddress: clientIp(req.headers),
  });
  return Response.json({ state });
}
