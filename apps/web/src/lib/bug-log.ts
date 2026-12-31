/**
 * What a bug report says happened just before it: the last errors, failed requests and pages of this tab.
 * Kept in memory only, and sent only when the person sends a report. Never bodies, headers or query strings.
 */
import { scrubPath } from './bug-report';

export interface LoggedError { at: string; message: string; stack: string | null; digest: string | null }
export interface LoggedRequest { at: string; method: string; path: string; status: number; requestId: string | null }
export interface LoggedPage { at: string; path: string }

const errors: LoggedError[] = [];
const requests: LoggedRequest[] = [];
const pages: LoggedPage[] = [];

function push<T>(list: T[], item: T, max: number) {
  list.push(item);
  if (list.length > max) list.shift();
}
const now = () => new Date().toISOString();

export function logError(message: string, stack?: string | null, digest?: string | null) {
  push(errors, { at: now(), message: message.slice(0, 2000), stack: stack?.slice(0, 4000) ?? null, digest: digest?.slice(0, 60) ?? null }, 10);
}

export function logPage(path: string) {
  push(pages, { at: now(), path: scrubPath(path) }, 10);
}

export const bugLog = () => ({ errors: [...errors], requests: [...requests], pages: [...pages] });

function logRequest(input: RequestInfo | URL, init: RequestInit | undefined, status: number, requestId: string | null) {
  try {
    const asked = input instanceof Request ? input : null;
    const url = new URL(asked?.url ?? String(input), window.location.href);
    if (url.origin !== window.location.origin) return;
    push(requests, { at: now(), method: (init?.method ?? asked?.method ?? 'GET').toUpperCase().slice(0, 10), path: scrubPath(url.pathname), status, requestId: requestId?.slice(0, 100) ?? null }, 15);
  } catch {
    /* logging must never break a request */
  }
}

/** Wraps window.fetch to note same-origin failures. The caller gets exactly what fetch gave. */
export function watchRequests() {
  const w = window as Window & { __bugLogFetch?: true };
  if (w.__bugLogFetch) return;
  w.__bugLogFetch = true;
  const original = window.fetch;
  window.fetch = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    const answer = original.call(window, input, init);
    answer.then(
      (r) => { if (r.status >= 400) logRequest(input, init, r.status, r.headers.get('x-request-id')); },
      (e: unknown) => { if ((e as Error | null)?.name !== 'AbortError') logRequest(input, init, 0, null); },
    );
    return answer;
  };
}
