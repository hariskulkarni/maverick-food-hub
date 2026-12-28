/**
 * PATCH /api/platform/settlements/settings — super-admin TCS and TDS rates used by every settlement. Audited.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireSuperAdminApi } from '@/server/api-auth';
import { getSettlementTaxes, MAX_SETTLEMENT_TAX_PCT, setSettlementTaxes } from '@/server/platform-settings';
import { audit } from '@/server/audit';
import { clientIp } from '@/server/http/client-ip';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const rate = z.number().min(0).max(MAX_SETTLEMENT_TAX_PCT);
const Body = z.object({ tcsPct: rate, tdsPct: rate }).strict();

export async function PATCH(req: NextRequest) {
  const session = await requireSuperAdminApi();
  if (session instanceof Response) return session;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: `Enter both rates, from 0 to ${MAX_SETTLEMENT_TAX_PCT}%.` }, { status: 400 });
  const before = await getSettlementTaxes();
  const after = await setSettlementTaxes(parsed.data);
  await audit('platform.settlement-taxes.update', {
    actorId: session.user.id,
    actorRole: session.user.role,
    entityType: 'PlatformSettings',
    entityId: 'settlement-taxes',
    before: { ...before },
    after: { ...after },
    ipAddress: clientIp(req.headers),
  });
  return Response.json(after);
}
