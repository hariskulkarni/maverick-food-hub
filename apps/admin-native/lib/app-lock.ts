/**
 * The app lock: how this phone asks who is there, and when. A PIN and a pattern are kept only as a PBKDF2 hash of
 * Android's own cryptography, in the store that the Keystore encrypts.
 */
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { clock, guard } from './app-guard';
import { t } from './i18n';
import { MAX_TRIES, mustLock, nextTry, startLock, waitLeft, type Clock, type Delay, type Tries } from './lock-rules';
import { createStore } from './store';

export type Method = 'pin' | 'pattern' | 'phone' | 'off';
export interface Lock {
  /** The account it was chosen for. */
  user: string;
  method: Method;
  /** Face or fingerprint first; the method is the way in when that fails. */
  bio: boolean;
  hideLine: boolean;
  delay: Delay;
  hash?: string; salt?: string; rounds?: number; algorithm?: string;
}
const KEY = 'lock';
const TRIES = 'lock_tries';
/** About half a second on a simple phone. Kept with each hash, so it can grow. */
const ROUNDS = 210_000;

export function readJson<T>(key: string): T | null {
  try { return JSON.parse(SecureStore.getItem(key) ?? 'null') as T | null; } catch { return null; }
}

/** An empty file, outside the store: a lock was chosen on this phone. */
const mark = new File(Paths.document, 'lock-chosen');
const setMark = () => { if (!mark.exists) mark.create(); };
const start = startLock(() => JSON.parse(SecureStore.getItem(KEY) ?? 'null') as Lock | null, mark.exists);
if (start.lock) try { setMark(); } catch { /* the next start does it */ }

const lock = createStore(start.lock);
/** A lock was chosen, but this phone cannot read it any more. */
const lost = createStore(start.lost);
export const useLockLost = lost.useValue;
export const isLockLost = lost.get;
const unlocked = createStore(false);
export const useLock = lock.useValue;
export const getLock = lock.get;
export const useUnlocked = unlocked.useValue;
export const isUnlocked = unlocked.get;
export const lockOn = (l: Lock | null) => !!l && l.method !== 'off';

// ── Windows that nobody may photograph ──────────────────────────────────────
const secret = new Set<string>();
function setSecret(why: string, on: boolean) {
  if (on) secret.add(why); else secret.delete(why);
  guard?.setSecure(secret.size > 0);
}
/** For screens that show or ask for a password, a code, a PIN or a pattern. */
export function useSecret(why: string, on = true) {
  useEffect(() => {
    if (!on) return;
    setSecret(why, true);
    return () => setSecret(why, false);
  }, [why, on]);
}

export function setUnlocked(open: boolean) {
  // Before the lock is drawn: a window takes this setting over only when it opens.
  setSecret('lock', !open);
  unlocked.set(open);
  if (!open) question.get()?.answer(false);
}

// ── What this phone can do ──────────────────────────────────────────────────
export interface Phone { screenLock: boolean; face: boolean; finger: boolean }
export async function phoneCan(): Promise<Phone> {
  const { SecurityLevel, AuthenticationType: T } = LocalAuthentication;
  const level = await LocalAuthentication.getEnrolledLevelAsync();
  const types = level >= SecurityLevel.BIOMETRIC_WEAK ? await LocalAuthentication.supportedAuthenticationTypesAsync() : [];
  return { screenLock: level !== SecurityLevel.NONE, face: types.includes(T.FACIAL_RECOGNITION), finger: types.includes(T.FINGERPRINT) };
}

let confirmedAt = -Infinity;
/** The phone's own question. `bio`: face or fingerprint only, because the app has its own way in beside it. */
export async function askPhone(message: string, bio = false): Promise<boolean> {
  const r = await LocalAuthentication.authenticateAsync({
    promptMessage: t(message), biometricsSecurityLevel: 'weak', disableDeviceFallback: bio, cancelLabel: t(bio ? 'Use the other way' : 'Cancel'),
  });
  if (r.success) confirmedAt = clock().elapsed;
  return r.success;
}

// ── PIN and pattern ─────────────────────────────────────────────────────────
const save = async (next: Lock) => { await SecureStore.setItemAsync(KEY, JSON.stringify(next)); setMark(); lost.set(false); lock.set(next); };

/** `code`: the digits, or the dots of the pattern. */
export async function saveLock(next: Pick<Lock, 'user' | 'method' | 'bio' | 'hideLine'>, code?: string) {
  const delay = lock.get()?.delay ?? 1;
  if (code === undefined) return save({ ...next, delay });
  if (!guard) throw new Error('app-guard');
  const salt = guard.random(16);
  const algorithm = guard.algorithm();
  await save({ ...next, delay, salt, algorithm, rounds: ROUNDS, hash: await guard.derive(code, salt, ROUNDS, algorithm) });
  await SecureStore.deleteItemAsync(TRIES);
}
export const changeLock = async (change: Partial<Pick<Lock, 'bio' | 'hideLine' | 'delay'>>) => {
  const now = lock.get();
  if (now) await save({ ...now, ...change });
};
export async function forgetLock() {
  lock.set(null);
  lost.set(false);
  try { if (mark.exists) mark.delete(); } catch { /* then the next start asks for the password */ }
  await Promise.allSettled([SecureStore.deleteItemAsync(KEY), SecureStore.deleteItemAsync(TRIES)]);
}

export const triesWait = () => waitLeft(readJson<Tries>(TRIES), clock());
export type Checked = { ok: true } | { ok: false; wait: number; left: number };
let checking = false;
/** `left` 0: that was the last try. */
export async function checkCode(code: string): Promise<Checked> {
  const l = lock.get();
  const before = readJson<Tries>(TRIES);
  const wait = waitLeft(before, clock());
  if (checking || wait > 0 || !guard || !l?.hash || !l.salt || !l.rounds || !l.algorithm) return { ok: false, wait, left: MAX_TRIES - (before?.n ?? 0) };
  checking = true;
  try {
    const now = nextTry(before, clock());
    await SecureStore.setItemAsync(TRIES, JSON.stringify(now));
    if (now.n <= MAX_TRIES && (await guard.derive(code, l.salt, l.rounds, l.algorithm)) === l.hash) {
      await SecureStore.deleteItemAsync(TRIES);
      return { ok: true };
    }
    return { ok: false, wait: waitLeft(now, clock()), left: Math.max(0, MAX_TRIES - now.n) };
  } finally {
    checking = false;
  }
}

// ── A fresh unlock before something that matters ────────────────────────────
const question = createStore<{ title: string; answer: (ok: boolean) => void } | null>(null);
export const useQuestion = question.useValue;

/** Before money, access and changes of the lock. Null: confirmed. Else what to tell the person ('' when they closed it). */
export async function confirmOwner(title: string): Promise<string | null> {
  const l = lock.get();
  if (l && (l.method === 'pin' || l.method === 'pattern')) {
    setSecret('question', true);
    const ok = await new Promise<boolean>((done) => question.set({ title, answer: (v) => { question.set(null); done(v); } }));
    setSecret('question', false);
    return ok ? null : '';
  }
  if (!(await phoneCan()).screenLock) return 'Choose a PIN or a pattern in Account first. It protects decisions about money and access.';
  return (await askPhone(title)) ? null : '';
}

// ── When it locks ───────────────────────────────────────────────────────────
let left: Clock | null = null;
AppState.addEventListener('change', (s) => {
  if (s === 'background') left = clock();
  else if (s === 'active') {
    const now = clock();
    const l = lock.get();
    // The phone's own question can be a screen of its own; coming back from it is not coming back to the app.
    if (l && lockOn(l) && unlocked.get() && now.elapsed - confirmedAt > 1500 && mustLock(left, now, l.delay)) setUnlocked(false);
    left = null;
    // Two frames: then the lock screen is on the glass.
    requestAnimationFrame(() => requestAnimationFrame(() => guard?.uncover()));
  }
});
