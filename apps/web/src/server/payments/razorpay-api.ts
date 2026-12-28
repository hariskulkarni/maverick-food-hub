/**
 * Minimal Razorpay REST client. Used instead of the SDK because the SDK has no timeout, throws a
 * TypeError on network errors and cannot send the refund idempotency header.
 *
 * `definite` is the field that protects money: true means Razorpay answered and refused, so nothing
 * happened. False (timeout, network, 5xx, 429, idempotency conflict) means the outcome is unknown and
 * the caller must leave its row PENDING.
 */
export interface RazorpayCreds {
  keyId: string;
  keySecret: string;
}

export class RazorpayApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly code: string | null,
    readonly definite: boolean,
  ) {
    super(message);
    this.name = 'RazorpayApiError';
  }
}

const TIMEOUT_MS = 10_000;

/** Overridable outside production only, so tests can point at a local fake gateway. */
function baseUrl(): string {
  const override = process.env.NODE_ENV !== 'production' ? process.env.RAZORPAY_API_BASE : undefined;
  return (override || 'https://api.razorpay.com').replace(/\/$/, '');
}

export async function razorpayRequest<T>(
  creds: RazorpayCreds,
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  opts: { body?: unknown; headers?: Record<string, string>; timeoutMs?: number } = {},
): Promise<T> {
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${baseUrl()}/v1${path}`, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString('base64')}`,
        ...(opts.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...opts.headers,
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: AbortSignal.timeout(opts.timeoutMs ?? TIMEOUT_MS),
      cache: 'no-store',
      redirect: 'error',
    });
    text = await res.text();
  } catch (e) {
    throw new RazorpayApiError(`Razorpay unreachable: ${(e as Error).name}`, null, null, false);
  }
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* handled below */
  }
  if (!res.ok) {
    const err = (json as { error?: { code?: string; description?: string } } | null)?.error;
    const definite = res.status >= 400 && res.status < 500 && ![408, 409, 425, 429].includes(res.status);
    throw new RazorpayApiError(err?.description || `Razorpay answered ${res.status}`, res.status, err?.code ?? null, definite);
  }
  if (json === null || typeof json !== 'object') {
    throw new RazorpayApiError('Razorpay sent an unreadable reply', res.status, null, false);
  }
  return json as T;
}
