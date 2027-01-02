/**
 * Every call to the server. The session is the staff website's own httpOnly cookie: Android keeps it in the cookie
 * store of the app, and the app never reads or stores it itself.
 */
import Constants from 'expo-constants';
import * as Device from 'expo-device';

export const API_BASE = (process.env.EXPO_PUBLIC_API_BASE || 'https://portal.flavrly.in').replace(/\/$/, '');
export const APP_VERSION = Constants.expoConfig?.version ?? '0';
/** The server gives the app its own session slot by this name, so signing in here does not end the browser's session. The model shows in the list of sign-ins. */
export const USER_AGENT = `FlavrlyAdmin/${APP_VERSION} (Android ${Device.osVersion ?? ''}; ${Device.modelName ?? 'phone'})`.replace(/[^\x20-\x7e]/g, '');

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public body?: unknown) { super(message); }
  /** No answer from the server: offline or timed out. */
  get offline() { return this.status === 0; }
}

let onSignedOut: () => void = () => {};
/** The session provider registers here: called when the server says that the session is over. */
export const setSignedOutHandler = (f: () => void) => { onSignedOut = f; };

export interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  json?: unknown;
  form?: FormData;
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
  let res: Response;
  try {
    res = await fetch(API_BASE + path, {
      method: o.method ?? (o.json !== undefined || o.form ? 'POST' : 'GET'),
      credentials: 'include',
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT, ...(o.json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...o.headers },
      body: o.form ?? (o.json !== undefined ? JSON.stringify(o.json) : undefined),
      signal: ctl.signal,
    });
  } catch {
    throw new ApiError(0, 'No connection to Flavrly. Check the internet and try again.');
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let body: unknown = text;
  try { body = text ? JSON.parse(text) : null; } catch { /* plain text */ }
  if (res.ok) return body as T;
  const b = (body && typeof body === 'object' ? body : {}) as { error?: unknown; message?: unknown; detail?: unknown; code?: unknown };
  if (res.status === 401 && !o.anonymous) onSignedOut();
  const said = [b.message, b.detail, b.error].find((x): x is string => typeof x === 'string' && /\s/.test(x));
  const fallback = res.status === 401 ? 'Your session is over. Sign in again.'
    : res.status === 403 ? 'Your account may not do this.'
    : res.status === 404 ? 'This no longer exists.'
    : res.status === 429 ? 'Too many tries. Wait a minute.'
    : 'Flavrly could not do this. Try again.';
  throw new ApiError(res.status, said ?? fallback, typeof b.code === 'string' ? b.code : undefined, body);
}
