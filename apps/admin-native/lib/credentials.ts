/** The sign-in of the server (NextAuth), as the staff website calls it. */
import { api } from './api';

export const csrfToken = async () => (await api<{ csrfToken: string }>('/api/auth/csrf', { anonymous: true })).csrfToken;

/** Null when the server let us in, else its code for why not. */
export async function signInWith(provider: 'email-password' | 'saved-login', fields: Record<string, string>): Promise<string | null> {
  const r = await api<{ url?: string } | null>(`/api/auth/callback/${provider}`, {
    anonymous: true,
    headers: { 'X-Auth-Return-Redirect': '1' }, // answer with the address instead of redirecting to a web page
    json: { ...fields, csrfToken: await csrfToken(), callbackUrl: '/' },
  });
  if (r?.url && !/[?&]error=/.test(r.url)) return null;
  return /[?&]code=([\w-]+)/.exec(r?.url ?? '')?.[1] ?? 'error';
}
