/**
 * GET /download/rider-app[?channel=beta][&platform=ios]
 *
 * Public download of the active rider app release (default: stable Android).
 *   - Hosted APK  → streamed from PRIVATE storage (never a static URL) with
 *                   Content-Type, Content-Disposition and the SHA-256 in
 *                   X-Checksum-SHA256. Next drops Content-Length from a stream.
 *   - External    → 302 to the registered download URL / store listing, after
 *                   checking that the link still works.
 *   - Rider agreement not accepted, in this browser or by the rider signed in → 302 to /rider-app, which asks for it.
 *   - None usable → 302 back to /rider-app?download=unavailable.
 * Every successful hand-off increments AppRelease.downloadCount. Rate-limited
 * per IP (the APK is large; this stops a single client hammering it).
 *
 * POST (the form on /rider-app) records that the rider agreement was accepted, then starts the download.
 */
import { NextRequest, NextResponse } from 'next/server';
import { getActiveRelease, parseChannel, parsePlatform, releaseFile } from '@/server/app-releases';
import { RIDER_AGREEMENT, RIDER_AGREEMENT_APPROVED } from '@/lib/rider-consent';
import { AGREEMENT_COOKIE, riderAgreementAccepted } from '@/server/agreement-cookie';
import { audit } from '@/server/audit';
import { requestLocale } from '@/i18n/request-locale';
import { clientIp } from '@/server/http/client-ip';
import { csrfGuard } from '@/server/http/csrf';
import { rateLimit } from '@/server/http/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function backToPage(reason: 'unavailable' | 'agreement'): Response {
  // Relative Location (RFC 7231) so it stays on whatever host served the request.
  return new Response(null, { status: 302, headers: { Location: `/rider-app?download=${reason}#${reason === 'agreement' ? 'agreement' : 'download'}`, 'Cache-Control': 'no-store' } });
}

export async function GET(req: NextRequest) {
  const rl = await rateLimit(req, { name: 'rider-app-download', limit: 10, windowMs: 60_000 });
  if (!rl.ok) return rl.response;
  const platform = parsePlatform(req.nextUrl.searchParams.get('platform'));
  const channel = parseChannel(req.nextUrl.searchParams.get('channel'));
  if (!platform || !channel) return new Response('Unknown platform or channel', { status: 400 });

  if (!(await riderAgreementAccepted())) return backToPage('agreement');

  const release = await getActiveRelease(platform, channel);
  return (release && (await releaseFile(release))) ?? backToPage('unavailable');
}

export async function POST(req: NextRequest) {
  const blocked = csrfGuard(req, req.nextUrl.pathname);
  if (blocked) return blocked;
  const rl = await rateLimit(req, { name: 'rider-app-agreement', limit: 10, windowMs: 60_000 });
  if (!rl.ok) return rl.response;
  const form = await req.formData().catch(() => null);
  const { version } = RIDER_AGREEMENT;
  if (!RIDER_AGREEMENT_APPROVED || form?.get('agree') !== 'yes' || form.get('version') !== version) return backToPage('agreement');
  // Nobody is signed in yet; the app asks again on the rider's own account.
  await audit('rider.agreement.download', {
    entityType: 'RiderAgreement',
    entityId: version,
    after: { version, language: await requestLocale() },
    ipAddress: clientIp(req.headers),
    userAgent: req.headers.get('user-agent'),
  });
  // Back to the page, which starts the download: the form-action policy blocks a form that ends on another host.
  const res = new NextResponse(null, { status: 303, headers: { Location: '/rider-app?download=accepted#download', 'Cache-Control': 'no-store' } });
  res.cookies.set(AGREEMENT_COOKIE, version, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 365 * 86400,
  });
  return res;
}
