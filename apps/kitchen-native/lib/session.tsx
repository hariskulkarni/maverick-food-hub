/** Who is signed in. The server decides; the app keeps nothing but this answer, in memory. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Networking } from 'react-native';
import * as alarm from '@/modules/kitchen-alarm';
import { api, API_BASE, ApiError, setSignedOutHandler } from './api';
import { csrfToken, signInWith } from './credentials';
import { getLang } from './i18n';
import { createStore } from './store';
import { clearLoads } from './use-load';

export interface Me {
  id: string; name: string | null; email: string | null;
  /** Only what this login may see. */
  restaurants: { id: string; name: string; branches: { id: string; name: string }[] }[];
  /** When the long stay of this tablet ends. */
  ends: string | null;
}
interface Session {
  me: Me | null;
  ready: boolean;
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
}
const SessionContext = createContext<Session>({ me: null, ready: false, reload: async () => {}, signOut: async () => {} });
export const useSession = () => useContext(SessionContext);

/** Why somebody is at the sign-in screen again. */
const notice = createStore<string | null>(null);
export const useSignInNotice = notice.useValue;
export const clearSignInNotice = () => notice.set(null);
const tell = (text: string) => notice.set(text);
/** The first question to the server failed: neither signed in nor signed out. */
const startError = createStore<ApiError | null>(null);
export const useStartError = startError.useValue;

/** The same call as the staff website makes. False when the server does not accept the code. */
export async function signInWithPassword(email: string, password: string, totp: string): Promise<boolean> {
  if ((await signInWith('email-password', { email, password, totp })) !== null) return false;
  await alarm.saveLogin({ base: API_BASE }).catch(() => false); // without it this tablet stays signed in for a shift only
  return true;
}

async function endSession() {
  await api('/api/auth/signout', { anonymous: true, headers: { 'X-Auth-Return-Redirect': '1' }, json: { csrfToken: await csrfToken() } });
}
async function forget() {
  await new Promise<void>((done) => Networking.clearCookies(() => done()));
  clearLoads();
}

const RENEW_MS = 10 * 60_000;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const ask = () => api<Me>('/api/app/kitchen/session', { anonymous: true });

/** One 401 can be a hiccup of the server, so it is asked three times; then the saved login brings a new session, if there is one. */
async function loadMe(): Promise<Me | 'ended'> {
  for (let n = 1; ; n++) {
    try { return await ask(); } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 401) throw e;
      if (n === 3) break;
      await wait(1000);
    }
  }
  const login = await alarm.renewLogin({ base: API_BASE });
  if (login === 'later') throw new ApiError(0, 'No connection to Flavrly. Check the internet and try again.');
  return login === 'ok' ? ask() : 'ended';
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);
  const signedIn = useRef(false);

  const keep = useCallback((next: Me | null) => { signedIn.current = !!next; setMe(next); setReady(true); startError.set(null); }, []);

  const reload = useCallback(async () => {
    try {
      const next = await loadMe();
      if (next !== 'ended') { notice.set(null); return keep(next); }
      // The alarm keeps running and warns loudly: a kitchen that is signed out hears no orders.
      if (signedIn.current || alarm.getState().running) tell('This tablet was signed out, so no order can ring here. Sign in again now. This happens after a new password, when somebody ends the session, or when a sixth device signs in with this login.');
      await forget();
      keep(null);
    } catch (e) {
      const error = e instanceof ApiError ? e : new ApiError(0, String(e));
      if (error.status === 403) {
        // An admin, a rider or a customer: it must not stay signed in here.
        alarm.stop();
        await alarm.endLogin({ base: API_BASE }).catch(() => {});
        await endSession().catch(() => {});
        await forget();
        tell(error.message);
        keep(null);
      } else if (!signedIn.current) startError.set(error);
    }
  }, [keep]);

  useEffect(() => {
    void reload();
    let asking = false;
    setSignedOutHandler(() => {
      if (asking || !signedIn.current) return;
      asking = true;
      void reload().finally(() => { asking = false; });
    });
    return () => setSignedOutHandler(() => {});
  }, [reload]);

  // After a power cut the tablet is often up before the Wi-Fi: nobody should have to tap "Try again".
  const failed = useStartError();
  useEffect(() => {
    if (!failed) return;
    const timer = setInterval(() => void reload(), 10_000);
    return () => clearInterval(timer);
  }, [failed, reload]);

  // The website's session slides forward through this call. The alarm service does the same while the app is closed.
  useEffect(() => {
    if (!me) return;
    let last = Date.now();
    const renew = () => {
      if (AppState.currentState !== 'active' || Date.now() - last < RENEW_MS) return;
      last = Date.now();
      api('/api/auth/session', { anonymous: true }).catch(() => { last = 0; });
    };
    const timer = setInterval(renew, 60_000);
    const sub = AppState.addEventListener('change', renew);
    return () => { clearInterval(timer); sub.remove(); };
  }, [me]);

  // Starting it again is harmless and repairs a service that Android has ended.
  useEffect(() => {
    if (!me) return;
    const start = () => { alarm.start({ base: API_BASE, lang: getLang() }); alarm.getState(); };
    start(); // not after the answer: an order must ring while the question is still open
    void alarm.askPermission().catch(() => false).then(start); // again, so that Android shows its notification now
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') start(); });
    return () => sub.remove();
  }, [me]);

  const signOut = useCallback(async () => {
    alarm.stop();
    await alarm.endLogin({ base: API_BASE }).catch(() => {});
    const ended = await endSession().then(() => true, () => false);
    await forget();
    if (ended) clearSignInNotice();
    else tell('You are signed out on this tablet. Flavrly could not be reached, so the session ends there by itself later.');
    keep(null);
  }, [keep]);

  const value = useMemo(() => ({ me, ready, reload, signOut }), [me, ready, reload, signOut]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
