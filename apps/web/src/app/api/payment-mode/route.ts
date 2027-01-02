import { inTestMode } from '@/server/payments/mode';

export const dynamic = 'force-dynamic';

/** Public: lets a page that stays open notice a switch. A failed read answers 500, so the page keeps what it shows. */
export async function GET() {
  return Response.json({ test: await inTestMode() }, { headers: { 'Cache-Control': 'no-store' } });
}
