/** GET: what /platform/discovery-cms opens with: the saved home page and the lists to choose from. */
import { requireCapabilityApi } from '@/server/api-auth';
import { discoveryPickers } from '@/server/content-pickers';
import { getDiscoveryConfig } from '@/server/discovery-cms';

export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireCapabilityApi('cms:read');
  if (gate instanceof Response) return gate;
  const [config, pickers] = await Promise.all([getDiscoveryConfig(), discoveryPickers()]);
  return Response.json({ config, ...pickers }, { headers: { 'Cache-Control': 'no-store' } });
}
