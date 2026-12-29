/**
 * C10 — resolve the real client IP from request headers.
 *
 * The left-most X-Forwarded-For hop is CLIENT-SUPPLIED and must never be
 * trusted: rotating it defeated every rate limit, the brute-force backoff, the
 * per-phone/per-IP OTP caps, and the SUPER_ADMIN login IP allowlist.
 *
 * Production ingress is Cloudflare -> nginx:
 *   - nginx sets `CF-Connecting-IP` via `real_ip_header`, trusting only the
 *     Cloudflare `set_real_ip_from` ranges, so it cannot be forged by a client;
 *   - nginx appends the real peer to X-Forwarded-For with
 *     `$proxy_add_x_forwarded_for`, so the trustworthy hop is the LAST element.
 *
 * Resolution order: CF-Connecting-IP (only with TRUST_CF=true), then X-Real-IP,
 * then the LAST XFF element.
 * Never the first. Returns null when nothing resolves (callers coarsen to a
 * global bucket rather than failing open on an attacker-chosen key).
 *
 * Dependency-free on purpose: safe to import from the edge middleware runtime.
 */
export function clientIp(headers: { get(name: string): string | null } | Headers): string | null {
  // CF-Connecting-IP is only trustworthy when every request provably comes via
  // Cloudflare (TRUST_CF=true). A request sent straight to the origin can carry
  // a forged one — nginx's real_ip module rewrites $remote_addr (→ X-Real-IP),
  // not the passed-through header — which bypassed the super-admin allowlist.
  if (process.env.TRUST_CF === 'true') {
    const cf = headers.get('cf-connecting-ip');
    if (cf && cf.trim()) return cf.trim();
  }

  const real = headers.get('x-real-ip');
  if (real && real.trim()) return real.trim();

  const xff = headers.get('x-forwarded-for');
  if (xff) {
    const hops = xff.split(',').map((s) => s.trim()).filter(Boolean);
    if (hops.length) return hops[hops.length - 1];
  }
  return null;
}

/** Who is calling, for audit and session rows. */
export function requestMeta(headers: { get(name: string): string | null } | null | undefined): { ipAddress: string | null; userAgent: string | null } {
  return { ipAddress: headers ? clientIp(headers) : null, userAgent: headers?.get('user-agent') ?? null };
}

/**
 * The key a rate limit or lockout counts under. One IPv6 customer holds a whole
 * /64, so counting single addresses would hand them unlimited fresh counters.
 * Never use this for audit rows or the allowlist: those need the full address.
 */
export function ipLimitKey(ip: string): string {
  if (!ip.includes(':')) return ip;
  let host: string;
  try {
    host = new URL(`http://[${ip.split('%')[0]}]`).hostname.slice(1, -1); // canonical spelling
  } catch {
    return ip;
  }
  const v4 = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(host);
  if (v4) return v4.slice(1).flatMap((h) => { const n = parseInt(h, 16); return [n >> 8, n & 255]; }).join('.');
  const [head, tail] = host.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  return [...left, ...Array(8 - left.length - right.length).fill('0'), ...right].slice(0, 4).join(':') + '::/64';
}
