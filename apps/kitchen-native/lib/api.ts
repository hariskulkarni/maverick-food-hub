/**
 * Every call to the server. The session is the staff website's own httpOnly cookie: Android keeps it in the cookie
 * store of the app, which the alarm service uses too, and no JavaScript reads it.
 */
import Constants from 'expo-constants';
import * as Device from 'expo-device';

export const API_BASE = (process.env.EXPO_PUBLIC_API_BASE || 'https://portal.flavrly.in').replace(/\/$/, '');
export const APP_VERSION = Constants.expoConfig?.version ?? '0';
/** The server knows a kitchen tablet by this name, and lets it stay signed in. The model shows in the list of sign-ins. The alarm service sends the same. */
export const USER_AGENT = `FlavrlyKitchen/${APP_VERSION} (Android ${Device.osVersion ?? ''}; ${Device.modelName ?? 'tablet'})`.replace(/[^\x20-\x7e]/g, '');

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public body?: unknown) { super(message); }
  /** No answer from the server: offline or timed out. */
  get offline() { return this.status === 0; }
}

let onSignedOut: () => void = () => {};
/** The session provider registers here: called when the server says that the session is over. */
export const setSignedOutHandler = (f: () => void) => { onSignedOut = f; };

const UNSURE = 'We could not confirm this. Look at what is shown now before you try again.';

export interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  json?: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
  headers?: Record<string, string>;
  /** For sign-in itself: a 401 is an answer there. */
  anonymous?: boolean;
}

export async function api<T = unknown>(path: string, o: ApiOptions = {}): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), o.timeoutMs ?? 20_000);
  o.signal?.addEventListener('abort', () => ctl.abort());
  const method = o.method ?? (o.json !== undefined ? 'POST' : 'GET');
  let res: Response;
  let text: string;
  try {
    res = await fetch(API_BASE + path, {
      method,
      credentials: 'include',
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT, ...(o.json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...o.headers },
      body: o.json !== undefined ? JSON.stringify(o.json) : undefined,
      signal: ctl.signal,
    });
    text = await res.text();
  } catch {
    // A change may have arrived although its answer did not.
    throw new ApiError(0, method === 'GET' || o.anonymous ? 'No connection to Flavrly. Check the internet and try again.' : `No connection to Flavrly. ${UNSURE}`);
  } finally {
    clearTimeout(timer);
  }
  let body: unknown = text;
  try { body = text ? JSON.parse(text) : null; } catch { /* plain text */ }
  if (res.ok) return body as T;
  const b = (body && typeof body === 'object' ? body : {}) as { error?: unknown; message?: unknown; detail?: unknown; code?: unknown };
  if (!o.anonymous && res.status === 401) onSignedOut();
  // "Validation failed" says nothing; the reasons stand beside it.
  const fields = (b as { fields?: Record<string, unknown> }).fields;
  const reasons = fields && typeof fields === 'object' ? Object.entries(fields).flatMap(([name, why]) => (Array.isArray(why) ? why.map((w) => `${name}: ${String(w)}`) : [])) : [];
  const said = [reasons.length ? reasons.slice(0, 3).join('. ') : undefined, b.message, b.detail, b.error].find((x): x is string => typeof x === 'string' && /\s/.test(x));
  const fallback = res.status === 401 ? 'Your session is over. Sign in again.'
    : res.status === 403 ? 'Your account may not do this.'
    : res.status === 404 ? 'This no longer exists.'
    : res.status === 429 ? 'Too many tries. Wait a minute.'
    : method !== 'GET' && res.status >= 500 ? UNSURE
    : 'Flavrly could not do this. Try again.';
  throw new ApiError(res.status, said ?? fallback, typeof b.code === 'string' ? b.code : undefined, body);
}

/** What to tell the person about a failed call: the server's own words where it has some. */
export const saidBy = (e: unknown) => (e instanceof ApiError ? e.message : 'Flavrly could not do this. Try again.');
/** A picture of a help article. */
export const picture = (src: string) => (src.startsWith('/') ? API_BASE + src : src);
