/**
 * Does this answer mean the server no longer knows the session? Only
 * /api/rider/me and refresh say so with a 401; every other rider route answers
 * 403 with the bare word "Forbidden" when nobody is signed in. Refusals with
 * another text or a code (not approved, test account, suspended) are not that.
 */
export function sessionOver(status: number, body: unknown): boolean {
  return status === 401 || (status === 403 && body === 'Forbidden');
}
