import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { log } from '../log';

let dummyHash: Promise<string> | undefined;

/**
 * Check a password. Without a stored hash it does the same slow work against a
 * dummy one, so response time does not tell which emails have an account.
 */
export async function passwordMatches(hash: string | null | undefined, password: string): Promise<boolean> {
  try {
    const against = hash || (await (dummyHash ??= argon2.hash(randomBytes(32).toString('hex'))));
    return (await argon2.verify(against, password)) && !!hash;
  } catch (e) {
    // A wrong password does not come here: argon2 throws on a broken hash or its own failure.
    log.error({ err: (e as Error).message }, 'password check failed to run');
    return false;
  }
}
