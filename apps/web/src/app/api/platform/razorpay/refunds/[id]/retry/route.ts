import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { clientIp } from '@/server/http/client-ip';
import { retryExtraRefund } from '@/server/razorpay/refunds';
import { RefundError } from '@/server/refund-error';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Send a failed refund of a late or extra payment again, as a new attempt. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSuperAdminApi();
  if (session instanceof Response) return session;
  const { id } = await params;
  try {
    const { refundId, status } = await retryExtraRefund(id, session.user.id);
    await audit('razorpay.refund.retry', {
      actorId: session.user.id, actorRole: session.user.role, entityType: 'Refund', entityId: refundId, after: { retryOf: id, status }, ipAddress: clientIp(req.headers),
    });
    return Response.json({ status });
  } catch (e) {
    if (e instanceof RefundError) return Response.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
