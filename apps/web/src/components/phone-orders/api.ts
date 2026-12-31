import type { PhoneOrderRow } from '@/lib/phone-order';

/** One way to call the staff routes: the answer or a plain sentence, never a thrown error. */
export type Answer<T> =
  | { ok: true; data: T; /** Server clock minus this device's clock, for countdowns. */ skew: number }
  | { ok: false; /** 0 when the request never got an answer. */ status: number; error: string; reason?: string; /** The unpaid order this number already has. */ phoneOrder?: PhoneOrderRow };

const OFFLINE = 'No connection. Check the internet and try again.';

type Init = { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; signal?: AbortSignal };
export type Call = <T>(url: string, init?: Init) => Promise<Answer<T>>;

export async function call<T>(url: string, init: Init = {}): Promise<Answer<T>> {
  try {
    const r = await fetch(url, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers: init.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: 'no-store',
      signal: init.signal,
    });
    const data = await r.json().catch(() => null);
    if (r.ok) {
      const at = Date.parse(r.headers.get('date') ?? '');
      return { ok: true, data: data as T, skew: Number.isNaN(at) ? 0 : at - Date.now() };
    }
    const error = typeof data?.error === 'string' ? data.error : 'Something went wrong. Please try again.';
    return { ok: false, status: r.status, error, reason: typeof data?.reason === 'string' ? data.reason : undefined, phoneOrder: data?.phoneOrder };
  } catch {
    return { ok: false, status: 0, error: OFFLINE };
  }
}

/** Names the restaurant in every staff request, so an order can never go to one that was chosen in another tab. */
export const callFor = (restaurantId: string): Call => (url, init = {}) =>
  init.body === undefined
    ? call(`${url}${url.includes('?') ? '&' : '?'}restaurantId=${encodeURIComponent(restaurantId)}`, init)
    : call(url, { ...init, body: { ...(init.body as object), restaurantId } });
