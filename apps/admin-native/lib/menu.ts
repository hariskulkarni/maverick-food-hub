/** The menu of the chosen branch for every menu screen, and sending photos and files. */
import { useSyncExternalStore } from 'react';
import { File } from 'expo-file-system';
import { api, API_BASE, ApiError, restaurantHeader, USER_AGENT } from './api';
import { refusedFields, type Menu } from './menu-rules';
import { useSession } from './session';
import { useLoad } from './use-load';

/** Kept outside the screens: a list of 500 ids does not belong in a route. */
const shared = { branch: {} as Record<string, string>, picked: null as string[] | null };
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const tell = () => listeners.forEach((l) => l());
/** The selected dishes of the list; null when nothing is being selected. */
export const setPicked = (ids: string[] | null) => { shared.picked = ids; tell(); };
export const getPicked = () => shared.picked;
export const usePicked = () => useSyncExternalStore(subscribe, getPicked);

export const menuPath = (restaurantId: string, branchId?: string) =>
  // `restaurant` is not read by the server: it keeps the kept answers of two restaurants apart.
  `/api/app/admin/menu?restaurant=${restaurantId}${branchId ? `&branch=${branchId}` : ''}`;

/** `live`: for a list. An editor must not get new data while somebody types. */
export function useMenu(live = false) {
  const restaurantId = useSession().me?.activeRestaurantId ?? null;
  const branchId = useSyncExternalStore(subscribe, () => (restaurantId ? shared.branch[restaurantId] : undefined));
  const load = useLoad<Menu>(restaurantId && menuPath(restaurantId, branchId), live ? { everyMs: 60_000, on: 'menu' } : undefined);
  const setBranch = (id: string) => { if (restaurantId) { shared.branch = { ...shared.branch, [restaurantId]: id }; shared.picked = null; tell(); } };
  return { load, menu: load.data, setBranch };
}

/** The server's own words for a refusal. */
export function saidBy(e: unknown): string {
  if (!(e instanceof ApiError)) return 'Flavrly could not do this. Try again.';
  // "Validation failed" alone does not say what to correct.
  return e.message === 'Validation failed' ? Object.entries(refusedFields(e.body)).map(([f, m]) => `${f}: ${m}`).join(', ') || e.message : e.message;
}

export const picture = (src: string | null | undefined) => (src ? (src.startsWith('/') ? API_BASE + src : src) : undefined);

/** A file for `api({ form })`: Expo's fetch wants a part that can return its own bytes. */
export const filePart = (uri: string, name: string, type: string) => ({ name, type, bytes: () => new File(uri).bytes() }) as unknown as Blob;

// A 401 outside `api` still has to end the session: one call through it does.
const sessionMayBeOver = (status: number) => { if (status === 401) void api('/api/app/admin/menu').catch(() => {}); };

/** Downloads a file as bytes. */
export async function bytesOf(path: string, json?: unknown): Promise<Uint8Array> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 60_000);
  try {
    const r = await fetch(API_BASE + path, {
      method: json === undefined ? 'GET' : 'POST', credentials: 'include', signal: ctl.signal,
      headers: { 'User-Agent': USER_AGENT, ...restaurantHeader(), ...(json === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: json === undefined ? undefined : JSON.stringify(json),
    });
    if (r.ok) return new Uint8Array(await r.arrayBuffer());
    sessionMayBeOver(r.status);
    const body = await r.json().catch(() => ({}));
    throw new ApiError(r.status, body.error || 'Could not make the file.', body.code, body);
  } catch (e) {
    throw e instanceof ApiError ? e : new ApiError(0, 'No connection to Flavrly. Check the internet and try again.');
  } finally { clearTimeout(timer); }
}

export interface Photo { uri: string; name: string; type: string }
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

/** Sends one photo and returns its address. `fetch` cannot report progress, XMLHttpRequest can. */
export function uploadPhoto(photo: Photo, folder: string, onProgress?: (part: number) => void): Promise<string> {
  return new Promise((done, fail) => {
    const form = new FormData();
    form.append('file', photo as unknown as Blob);
    form.append('folder', folder);
    const x = new XMLHttpRequest();
    x.open('POST', `${API_BASE}/api/admin/upload`);
    x.withCredentials = true;
    x.timeout = 120_000;
    x.setRequestHeader('Accept', 'application/json');
    x.setRequestHeader('User-Agent', USER_AGENT);
    for (const [name, value] of Object.entries(restaurantHeader())) x.setRequestHeader(name, value);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    x.onerror = x.ontimeout = () => fail(new ApiError(0, 'No connection to Flavrly. Check the internet and try again.'));
    x.onload = () => {
      let body: { url?: string; error?: string; code?: string } = {};
      try { body = JSON.parse(x.responseText); } catch { /* not JSON */ }
      if (x.status < 300 && body.url) { done(body.url); return; }
      sessionMayBeOver(x.status);
      fail(new ApiError(x.status, body.error || 'Could not upload the photo.', body.code, { ...body, retryAfter: Number(x.getResponseHeader('Retry-After')) || 0 }));
    };
    x.send(form);
  });
}
