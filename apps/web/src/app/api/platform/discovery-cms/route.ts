/**
 * Discovery-page CMS — platform-wide content for `/restaurants`.
 *   GET   — current parsed config.
 *   PATCH — { config } → validate, persist, revalidate the discovery page.
 *
 * Guarded by requireSuperAdmin(). Validation is total (parseDiscoveryConfig
 * never throws and always returns a complete object), so a malformed payload
 * is sanitised rather than rejected. Responses are no-store.
 */

import { NextRequest } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireCapabilityApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { getDiscoveryConfig, saveDiscoveryConfig } from '@/server/discovery-cms';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

export async function GET() {
  const gate = await requireCapabilityApi('cms:read');
  if (gate instanceof Response) return gate;
  const config = await getDiscoveryConfig();
  return Response.json({ config }, { headers: NO_STORE });
}

export async function PATCH(req: NextRequest) {
  const gate = await requireCapabilityApi('cms:write');
  if (gate instanceof Response) return gate;
  const session = gate;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400, headers: NO_STORE });
  }
  const incoming = body?.config ?? body;
  // Anything else would be saved as the default home page, over the current one.
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming) || !Object.keys(incoming).length) {
    return Response.json({ error: 'Nothing to save' }, { status: 400, headers: NO_STORE });
  }

  const config = await saveDiscoveryConfig(incoming, session.user.id);
  await audit('platform.discovery_cms.update', {
    actorId: session.user.id,
    actorRole: session.user.role,
    entityType: 'SiteContent',
    entityId: 'discovery',
  });

  revalidatePath('/restaurants');
  return Response.json({ config }, { headers: NO_STORE });
}
