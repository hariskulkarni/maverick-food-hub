import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { classifyAddress } from '@/server/pg/security';

/**
 * Connection options for a tenant's own mail server, which must be on the public internet.
 * Connects to the address that was checked, so the name cannot point elsewhere a moment later.
 */
export async function smtpTarget(rawHost: string | undefined): Promise<{ host: string; tls?: { servername: string } }> {
  const host = (rawHost ?? '').trim();
  const addrs = await lookup(host, { all: true }).catch(() => []);
  if (!host || !addrs.length) throw new Error('The SMTP host could not be found. Check the spelling.');
  if (!addrs.every((a) => classifyAddress(a.address) === 'public')) throw new Error('The SMTP host must be a public mail server.');
  const address = (addrs.find((a) => a.family === 4) ?? addrs[0]).address;
  return { host: address, ...(isIP(host) ? {} : { tls: { servername: host } }) };
}

/** Why this host is refused, or null when fine. */
export async function smtpHostError(provider: string, config: Record<string, string>): Promise<string | null> {
  if (provider !== 'SMTP') return null;
  return smtpTarget(config.host).then(() => null, (e: Error) => e.message);
}
