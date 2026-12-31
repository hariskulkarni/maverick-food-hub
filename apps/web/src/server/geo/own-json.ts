/** JSON from a map service on our own server. The address comes from the environment only, never from a caller. */
const MAX_BYTES = 5_000_000;

/** Throws on a refusal, a time-out or an answer that is too large. Errors never hold the request: it has people's locations in it. */
export async function ownJson(url: string, body: unknown, timeoutMs: number): Promise<unknown> {
  const res = await fetch(url, {
    ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
    headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new RefusedError(`map service: HTTP ${res.status}`, res.status);
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = res.body?.getReader();
  for (let part = await reader?.read(); part && !part.done; part = await reader!.read()) {
    size += part.value.length;
    if (size > MAX_BYTES) {
      await reader!.cancel();
      throw new Error('map service: answer too large');
    }
    chunks.push(part.value);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

/** The service answered, and said no. */
export class RefusedError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}
