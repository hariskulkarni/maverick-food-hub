/**
 * GET /api/app/admin/latest?versionCode=12 — update check of the Flavrly Admin app. Same answer as
 * /api/app/rider/latest. Open to everybody, because an old build must learn of the update before sign-in; the
 * link then leads to the page for signed-in staff. A signed-in app gets a short-lived link to the file itself.
 */
import { NextRequest } from 'next/server';
import { ADMIN_APP, getDownloadableRelease, toPublicDto, updateStatus } from '@/server/app-releases';
import { adminAppLink, adminAppStaff } from '@/server/admin-app-download';
import { rateLimit } from '@/server/http/rate-limit';
import { PORTAL_HOST } from '@/server/hosts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const rl = await rateLimit(req, { name: 'admin-app-latest', limit: 60, windowMs: 60_000 });
  if (!rl.ok) return rl.response;
  const code = req.nextUrl.searchParams.get('versionCode');
  const current = code && /^\d{1,10}$/.test(code) ? Number(code) : null;
  const release = await getDownloadableRelease('ANDROID', 'STABLE', ADMIN_APP);
  const latest = release ? toPublicDto(release) : null;
  if (latest && (await adminAppStaff())) latest.downloadUrl = await adminAppLink(`https://${PORTAL_HOST}`);
  return Response.json({ latest, ...updateStatus(current, latest) }, { headers: { 'Cache-Control': 'no-store' } });
}
