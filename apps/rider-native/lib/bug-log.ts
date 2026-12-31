/**
 * What a bug report says happened just before it: the last errors, failed requests and screens of this session.
 * Kept in memory only and sent only when the rider sends a report. Never bodies, headers or query strings.
 */
import { useEffect } from 'react';

const errors: { at: string; message: string; stack: string | null }[] = [];
const requests: { at: string; method: string; path: string; status: number; requestId: string | null }[] = [];
const pages: { at: string; path: string }[] = [];

function push<T>(list: T[], item: T, max: number) {
  list.push(item);
  if (list.length > max) list.shift();
}
const now = () => new Date().toISOString();

export function logError(message: string, stack?: string | null) {
  push(errors, { at: now(), message: message.slice(0, 2000), stack: stack?.slice(0, 4000) ?? null }, 10);
}
/** status 0 = no answer. */
export function logRequest(method: string, path: string, status: number, requestId: string | null = null) {
  push(requests, { at: now(), method, path: path.split('?')[0], status, requestId }, 15);
}
export function logPage(path: string) {
  push(pages, { at: now(), path }, 10);
}
export const bugLog = () => ({ errors: [...errors], requests: [...requests], pages: [...pages] });

let hiding = 0;
/** While `on`, a bug report is made without a picture: the screen shows a code, a document or bank details. */
export function useNoBugPicture(on: boolean) {
  useEffect(() => {
    if (!on) return;
    hiding += 1;
    return () => {
      hiding -= 1;
    };
  }, [on]);
}
export const pictureAllowed = () => hiding === 0;
