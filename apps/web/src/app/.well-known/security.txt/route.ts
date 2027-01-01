import { brand } from '@/lib/brand';

export const dynamic = 'force-dynamic';

/** GET /.well-known/security.txt (RFC 9116): how to report a security problem. */
export function GET() {
  const expires = new Date(Date.now() + 180 * 86_400_000).toISOString();
  return new Response(
    [
      `Contact: ${brand.supportEmail ? `mailto:${brand.supportEmail}` : `${brand.url}/contact`}`,
      `Expires: ${expires}`,
      'Preferred-Languages: en',
      `Canonical: ${brand.url}/.well-known/security.txt`,
      ''
    ].join('\n'),
    { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
  );
}
