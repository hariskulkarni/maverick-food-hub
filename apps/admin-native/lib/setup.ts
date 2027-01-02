/** What the setup and content screens share: the server's words, first passwords, and the draft of a new restaurant. */
import { File, Paths } from 'expo-file-system';
import { api, ApiError, type ApiOptions } from './api';
import { guard } from './app-guard';
import { saidBy } from './menu';
import { draftToKeep, keptDraft, passwordFrom, type Draft } from './setup-rules';

/** The server's own words for a refusal. Some of these routes answer in plain text, others with a list of fields. */
export function said(e: unknown): string {
  if (!(e instanceof ApiError)) return saidBy(e);
  if (typeof e.body === 'string' && e.status < 500 && e.body && e.body.length < 200 && !e.body.includes('<')) return e.body;
  const issues = (e.body as { issues?: { fieldErrors?: Record<string, string[]> } | null } | null)?.issues;
  const fields = issues && !Array.isArray(issues) ? Object.values(issues.fieldErrors ?? {}).flat() : [];
  return fields.length ? [...new Set(fields)].join(' ') : saidBy(e);
}

/** `api`, with a refusal said in the server's own words whatever its shape. */
export async function send<T = unknown>(path: string, options?: ApiOptions): Promise<T> {
  try { return await api<T>(path, options); } catch (e) { throw e instanceof ApiError ? new ApiError(e.status, said(e), e.code, e.body) : e; }
}

export function firstPassword(): string {
  for (let i = 0; guard && i < 5; i++) {
    const password = passwordFrom(guard.random(32));
    if (password) return password;
  }
  throw new Error('app-guard');
}

/** In the private folder of the app, which Android does not back up. Each account has its own. */
const draftFile = (user: string) => new File(Paths.document, `new-restaurant-${user.replace(/\W/g, '')}.json`);
export function readDraft(user: string): Draft | null {
  try { const f = draftFile(user); return f.exists ? keptDraft(f.textSync()) : null; } catch { return null; }
}
/** False when the phone could not keep it. */
export function keepDraft(user: string, d: Draft): boolean {
  try { draftFile(user).writeSync(draftToKeep(d)); return true; } catch { return false; }
}
export function dropDraft(user: string) {
  try { const f = draftFile(user); if (f.exists) f.delete(); } catch { /* The next draft overwrites it. */ }
}
