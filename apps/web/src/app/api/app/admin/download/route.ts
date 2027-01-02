/** GET /api/app/admin/download[?token=] — the live Flavrly Admin APK, for signed-in staff or with a link from the app. */
import { NextRequest } from 'next/server';
import { ADMIN_APP, getActiveRelease, releaseFile } from '@/server/app-releases';
import { mayDownloadAdminApp } from '@/server/admin-app-download';
import { unauthenticated } from '@/server/api-auth';
import { rateLimit } from '@/server/http/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const rl = await rateLimit(req, { name: 'admin-app-download', limit: 10, windowMs: 60_000 });
  if (!rl.ok) return rl.response;
  if (!(await mayDownloadAdminApp(req.nextUrl.searchParams.get('token')))) return unauthenticated();
  const release = await getActiveRelease('ANDROID', 'STABLE', ADMIN_APP);
  return (release && (await releaseFile(release))) ?? Response.json({ error: 'The app cannot be downloaded right now.' }, { status: 404 });
}
