/** The platform account's old webhook URL. New setups use /api/payments/rzp/webhook/platform. */
import { handleRazorpayWebhook } from '@/server/payments/razorpay-inbox';
import { RAZORPAY_PLATFORM_OWNER } from '@/server/payments/razorpay-creds';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  return handleRazorpayWebhook(req, RAZORPAY_PLATFORM_OWNER);
}
