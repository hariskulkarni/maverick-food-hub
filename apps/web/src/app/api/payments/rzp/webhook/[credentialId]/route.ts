/**
 * POST /api/payments/rzp/webhook/<credentialId>
 * One URL per Razorpay account: a restaurant id, or "platform" for the env keys. The id is not a secret;
 * the signature is what counts. See server/payments/razorpay-inbox.ts.
 */
import { handleRazorpayWebhook } from '@/server/payments/razorpay-inbox';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request, { params }: { params: Promise<{ credentialId: string }> }) {
  return handleRazorpayWebhook(req, (await params).credentialId);
}
