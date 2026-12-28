import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { clientIp } from '@/server/http/client-ip';
import { recheckRazorpayRefund } from '@/server/razorpay/refunds';
import { RefundError } from '@/server/refund-error';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Ask Razorpay about one refund now, instead of waiting for the sweep. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSuperAdminApi();
  if (session instanceof Response) return session;
  const { id } = await params;
  try {
    const { status } = await recheckRazorpayRefund(id);
    await audit('razorpay.refund.recheck', {
      actorId: session.user.id, actorRole: session.user.role, entityType: 'Refund', entityId: id, after: { status }, ipAddress: clientIp(req.headers),
    });
    return Response.json({ status });
  } catch (e) {
    if (e instanceof RefundError) return Response.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
