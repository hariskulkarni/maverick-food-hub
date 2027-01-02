/** Who may download the Flavrly Admin and Flavrly Kitchen apps: signed-in staff, or the installed app's own link, which is good for ten minutes. */
import { Role } from '@prisma/client';
import { NextRequest } from 'next/server';
import { unauthenticated } from './api-auth';
import { getActiveRelease, getDownloadableRelease, releaseFile, toPublicDto, updateStatus } from './app-releases';
import { auth } from './auth';
import { PORTAL_HOST } from './hosts';
import { rateLimit } from './http/rate-limit';
import { ADMIN_APP_ROLES } from './sessions';
import { signToken, verifyToken } from './signed-token';

export type StaffApp = 'admin' | 'kitchen';
/** The kitchen app also for admins and the Flavrly team, who set up the tablet. Only kitchen logins can sign in to it. */
export const DOWNLOAD_ROLES: Record<StaffApp, readonly Role[]> = { admin: ADMIN_APP_ROLES, kitchen: [Role.KITCHEN, ...ADMIN_APP_ROLES] };
export const appFile = (app: StaffApp) => `/api/app/${app}/download`;
const scope = (app: StaffApp) => `${app}-app-download`;

async function staffOf(app: StaffApp): Promise<boolean> {
  const role = (await auth())?.user?.role;
  return !!role && DOWNLOAD_ROLES[app].includes(role);
}

/**
 * GET /api/app/<app>/latest?versionCode=12 — update check of the app. Same answer as /api/app/rider/latest. Open to
 * everybody, because an old build must learn of the update before sign-in; the link then leads to the page for
 * signed-in staff. A signed-in app gets a short-lived link to the file itself, for the phone's browser, which has no
 * session of its own.
 */
export const latestRoute = (app: StaffApp) => async (req: NextRequest) => {
  const rl = await rateLimit(req, { name: `${app}-app-latest`, limit: 60, windowMs: 60_000 });
  if (!rl.ok) return rl.response;
  const code = req.nextUrl.searchParams.get('versionCode');
  const current = code && /^\d{1,10}$/.test(code) ? Number(code) : null;
  const release = await getDownloadableRelease('ANDROID', 'STABLE', app);
  const latest = release ? toPublicDto(release) : null;
  if (latest && (await staffOf(app))) latest.downloadUrl = `https://${PORTAL_HOST}${appFile(app)}?token=${await signToken({ scope: scope(app) }, 600)}`;
  return Response.json({ latest, ...updateStatus(current, latest) }, { headers: { 'Cache-Control': 'no-store' } });
};

/** GET /api/app/<app>/download[?token=] — the live APK, for signed-in staff or with a link from the app. */
export const downloadRoute = (app: StaffApp) => async (req: NextRequest) => {
  const rl = await rateLimit(req, { name: `${app}-app-download`, limit: 10, windowMs: 60_000 });
  if (!rl.ok) return rl.response;
  if (!(await verifyToken(req.nextUrl.searchParams.get('token'), { scope: scope(app) })) && !(await staffOf(app))) return unauthenticated();
  const release = await getActiveRelease('ANDROID', 'STABLE', app);
  return (release && (await releaseFile(release))) ?? Response.json({ error: 'The app cannot be downloaded right now.' }, { status: 404 });
};
