import { existsSync, readFileSync } from 'node:fs';

// scripts/deploy-remote.sh builds into whichever of .next-a / .next-b is idle (NEXT_DIST_DIR) and
// then names it in .next-current. Everywhere else, and on a server not yet deployed that way: .next.
const pointer = new URL('.next-current', import.meta.url);
const liveSlot = existsSync(pointer) ? readFileSync(pointer, 'utf8').trim() : '';
const distDir = process.env.NEXT_DIST_DIR || (/^\.next-[ab]$/.test(liveSlot) ? liveSlot : '.next');

// HTTPS-only directives (upgrade-insecure-requests, HSTS) must NOT be sent
// when the site is served over plain HTTP — upgrade-insecure-requests would
// force every CSS/JS/image to load over https:// and break the whole page.
// Gate them on NEXTAUTH_URL being an https:// origin, so they switch on
// automatically once you put the site behind TLS (no code change needed).
const httpsEnabled = () => (process.env.NEXTAUTH_URL || '').startsWith('https://');

/**
 * The one Content-Security-Policy. `inline` is what lets inline scripts run: 'unsafe-inline' on
 * public pages, a per-request nonce on the pages listed in src/middleware.ts.
 */
function csp(inline) {
  // React's development tools need eval; the production build does not.
  const dev = process.env.NODE_ENV === 'development';

  // The super-admin "YouPI Admin" page embeds the self-hosted YouPI admin hub
  // in an iframe, so its origin must be allowed as a frame-src child. Derived
  // from the same env var the page uses; falls back to the pilot subdomain.
  const youpiAdminOrigin = (() => {
    try { return new URL(process.env.NEXT_PUBLIC_YOUPI_ADMIN_URL || 'https://pay-admin.flavrly.in').origin; }
    catch { return 'https://pay-admin.flavrly.in'; }
  })();

  // The admin hub sits behind Authelia: the first in-frame load 302-redirects
  // to the Authelia login origin (password + TOTP), so that origin must be a
  // frame-src child too, or the browser blocks the login screen inside the
  // iframe. Derived from NEXT_PUBLIC_YOUPI_AUTH_URL; falls back to the pilot
  // auth subdomain.
  const youpiAuthOrigin = (() => {
    try { return new URL(process.env.NEXT_PUBLIC_YOUPI_AUTH_URL || 'https://auth.flavrly.in').origin; }
    catch { return 'https://auth.flavrly.in'; }
  })();

  // Pragmatic, allowlist-based: it locks down framing, object/base/form targets and bounds
  // where scripts/styles/images/connections may come from, while explicitly allowing the
  // third parties this app needs: Razorpay, PhonePe, the MSG91 login widget (which also
  // loads from hostnsoft.com, and hCaptcha for its captcha) and maps: OpenFreeMap (fetched, drawn by a blob: worker) with OpenStreetMap pictures as the fallback. Google sign-in is a redirect: no script host.
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    // PhonePe's redirect flow POSTs the browser onward to mercury and to bank
    // ACS pages; 'self' alone would block the hand-off.
    "form-action 'self' https://*.razorpay.com https://mercury.phonepe.com https://mercury-stg.phonepe.com https://*.phonepe.com",
    // mercury*.phonepe.com serves the PayPage checkout bundle (mercury-stg for
    // UAT, mercury for production); api*.phonepe.com is the PG API host the
    // bundle talks to.
    `script-src 'self' ${inline}${dev ? " 'unsafe-eval'" : ''} https://checkout.razorpay.com https://*.razorpay.com https://mercury.phonepe.com https://mercury-stg.phonepe.com https://*.phonepe.com https://verify.msg91.com https://control.msg91.com https://*.msg91.com https://pass.hostnsoft.com https://*.hostnsoft.com https://hcaptcha.com https://*.hcaptcha.com`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://hcaptcha.com https://*.hcaptcha.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://flavrly.in https://*.razorpay.com https://images.unsplash.com https://*.unsplash.com https://tile.openstreetmap.org https://*.googleusercontent.com" +
      (process.env.IMAGE_CDN_HOST ? ` https://${process.env.IMAGE_CDN_HOST}` : ''),
    "connect-src 'self' https://api.razorpay.com https://lumberjack.razorpay.com https://*.razorpay.com https://api.phonepe.com https://api-preprod.phonepe.com https://mercury.phonepe.com https://mercury-stg.phonepe.com https://*.phonepe.com https://tiles.openfreemap.org https://control.msg91.com https://verify.msg91.com https://*.msg91.com https://pass.hostnsoft.com https://*.hostnsoft.com https://hcaptcha.com https://*.hcaptcha.com",
    // The PhonePe iframe PayPage renders inside a mercury-hosted frame; UPI
    // intent hand-offs also need the upi:// scheme to survive form-action.
    "frame-src 'self' https://*.razorpay.com https://mercury.phonepe.com https://mercury-stg.phonepe.com https://*.phonepe.com https://accounts.google.com https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com https://verify.msg91.com https://*.msg91.com https://pass.hostnsoft.com https://*.hostnsoft.com https://hcaptcha.com https://*.hcaptcha.com https://www.google.com " + youpiAdminOrigin + " " + youpiAuthOrigin,
    // Hero/carousel videos: same-origin uploads (/uploads), blob previews,
    // and pasted external direct-file URLs (CDN/S3) over https.
    "media-src 'self' blob: data: https:",
    "worker-src 'self' blob:",
    // Only force https upgrades when the site actually serves over https.
    ...(httpsEnabled() ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir,
  // Compiled in, so a running build reads its own manifest and cache folder.
  // STRICT_CSP: middleware puts a fresh nonce in it and replaces the header set below.
  env: { BUILD_DIST_DIR: distDir, STRICT_CSP: csp("'nonce-{nonce}'") },
  // NOTE: do NOT set `output: 'standalone'`. Production runs via `pm2 → next start`
  // (see scripts/deploy-remote.sh + the rm-web pm2 process). Standalone mode emits
  // `.next/standalone/server.js` and makes `next start` serve an inconsistent build
  // ("next start does not work with output: standalone"), which caused stale/old
  // pages to be served after deploys. With standalone off, `next start` serves the
  // freshly built `.next` correctly.
  // Lint runs in CI / local dev — it should not gate a production build.
  // TypeScript errors still block the build (ignoreBuildErrors stays false).
  // Don't advertise the framework (info-disclosure hardening).
  poweredByHeader: false,
  eslint: { ignoreDuringBuilds: true },
  serverExternalPackages: ['twilio', 'nodemailer', 'pdfkit', 'argon2', 'exceljs', '@aws-sdk/client-s3'],
  experimental: {
    serverActions: { bodySizeLimit: '10mb' }
  },
  images: {
    // Next's built-in optimizer fails on local /uploads files in this self-hosted setup.
    // The loader sends those through our own /img route and leaves unknown hosts alone.
    loader: 'custom',
    loaderFile: './src/lib/image-loader.ts',
    // Allowlist only — no wildcard `**`. Unsplash covers seed/demo imagery.
    // Restaurant-uploaded images are served from the same origin (local storage)
    // or your configured object store: set IMAGE_CDN_HOST (e.g. cdn.example.com
    // or my-bucket.s3.ap-south-1.amazonaws.com) to allow that host too.
    remotePatterns: [
      { protocol: 'https', hostname: 'images.unsplash.com' },
      { protocol: 'https', hostname: 'plus.unsplash.com' },
      { protocol: 'https', hostname: '**.unsplash.com' },
      ...(process.env.IMAGE_CDN_HOST
        ? [{ protocol: 'https', hostname: process.env.IMAGE_CDN_HOST }]
        : [])
    ]
  },
  async headers() {
    const securityHeaders = [
      { key: 'Content-Security-Policy', value: csp("'unsafe-inline'") },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      // Isolate our browsing context from cross-origin windows, while still
      // allowing our own popups (Razorpay checkout / Google OAuth) to keep their
      // opener relationship.
      { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self), payment=(self "https://api.razorpay.com" "https://checkout.razorpay.com")' },
      // HSTS only when actually serving over HTTPS (meaningless/ignored over HTTP). 2 years + preload.
      ...(httpsEnabled()
        ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' }]
        : []),
    ];

    return [
      {
        source: '/(.*)',
        headers: securityHeaders
      },
      {
        // Next sends public files with max-age=0: every visit asked for them again.
        source: '/:file(hero\\.mp4|hero-poster\\.jpg|banners/.*|tutorials/.*)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }]
      },
      {
        source: '/api/events',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-transform' },
          { key: 'Connection', value: 'keep-alive' },
          { key: 'X-Accel-Buffering', value: 'no' }
        ]
      }
    ];
  }
};

export default nextConfig;
