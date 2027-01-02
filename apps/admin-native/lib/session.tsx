/** Who is signed in. The server decides; the app keeps nothing but this answer, in memory. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Networking } from 'react-native';
import { Image } from 'expo-image';
import { api, ApiError, setOpenRestaurant, setSignedOutHandler } from './api';
import { forgetLock, isLockLost, isUnlocked, setUnlocked } from './app-lock';
import { clearBadges } from './badges';
import { csrfToken, signInWith } from './credentials';
import { endSavedLogin, getSavedWho, touchSavedLogin, wantSavedLogin } from './saved-login';
import { createStore } from './store';
import { clearLoads } from './use-load';

export type StaffRole = 'ADMIN' | 'SUPER_ADMIN' | 'ADMIN_ASSIST' | 'DEVELOPER' | 'QA' | 'GUEST';
export interface Me {
  id: string; name: string | null; email: string | null; role: StaffRole;
  /** Capabilities of a platform account (server/permissions.ts). Empty for a restaurant admin. */
  can: string[];
  /** Restaurants of a restaurant admin; the active one is what the server uses for the next calls. */
  restaurants: { id: string; name: string; branches: { id: string; name: string }[] }[];
  activeRestaurantId: string | null;
}
export interface Session {
  me: Me | null;
  ready: boolean;
  reload: () => Promise<void>;
  /** `why`: what the sign-in screen says, when it was not the person's own wish. */
  signOut: (why?: string) => Promise<void>;
  setActiveRestaurant: (id: string) => Promise<void>;
}
export const SessionContext = createContext<Session>({ me: null, ready: false, reload: async () => {}, signOut: async () => {}, setActiveRestaurant: async () => {} });
export const useSession = () => useContext(SessionContext);
export const isPlatform = (m: Me | null) => !!m && m.role !== 'ADMIN';

/** Runs before the session ends, while the server still knows the phone: for example, to stop its push messages. */
export const beforeSignOut = new Set<() => Promise<unknown>>();

/** Why somebody is at the sign-in screen again. */
const notice = createStore<string | null>(null);
export const useSignInNotice = notice.useValue;
export const setSignInNotice = notice.set;
export const clearSignInNotice = () => notice.set(null);
/** The first question to the server failed: neither signed in nor signed out. */
const startError = createStore<ApiError | null>(null);
export const useStartError = startError.useValue;

/** The same call as the staff website makes. False when the server does not accept the code. */
export async function signInWithPassword(email: string, password: string, totp: string): Promise<boolean> {
  if ((await signInWith('email-password', { email, password, totp })) !== null) return false;
  if (isLockLost()) await forgetLock(); // a full sign-in may choose a new one
  wantSavedLogin();
  return true;
}

const setActive = (restaurantId: string) => api('/api/admin/active-restaurant', { json: { restaurantId }, anonymous: true });
async function loadMe(): Promise<Me> {
  const me = await api<Me>('/api/app/admin/session', { anonymous: true });
  if (me.activeRestaurantId || !me.restaurants[0]) return me;
  await setActive(me.restaurants[0].id);
  return { ...me, activeRestaurantId: me.restaurants[0].id };
}

async function endSession() {
  await api('/api/auth/signout', { anonymous: true, headers: { 'X-Auth-Return-Redirect': '1' }, json: { csrfToken: await csrfToken() } });
}
async function forget() {
  await new Promise<void>((done) => Networking.clearCookies(() => done()));
  clearLoads();
  clearBadges();
  await Promise.allSettled([Image.clearMemoryCache(), Image.clearDiskCache()]);
}

const RENEW_MS = 10 * 60_000;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);
  const signedIn = useRef(false);

  const keep = useCallback((next: Me | null) => { signedIn.current = !!next; setOpenRestaurant(next?.activeRestaurantId ?? null); setMe(next); setReady(true); startError.set(null); }, []);

  const reload = useCallback(async () => {
    try {
      const next = await loadMe();
      notice.set(null);
      keep(next);
    } catch (e) {
      const error = e instanceof ApiError ? e : new ApiError(0, String(e));
      if (error.status === 401 || error.status === 403) {
        if (error.status === 403) {
          // A customer, kitchen or rider account: it must not stay signed in here.
          notice.set(error.message);
          await endSession().catch(() => {});
          await endSavedLogin(false);
        } else if (getSavedWho()) {
          // The lock screen: an unlock brings a new session, or the news that the saved login has ended.
          setUnlocked(false);
        } else if (signedIn.current) {
          notice.set('Your session is over. It ends when you sign in on another phone, when somebody signs you out, or after 8 hours without use.');
        }
        await forget();
        keep(null);
      } else if (!signedIn.current) startError.set(error);
    }
  }, [keep]);

  useEffect(() => {
    void reload();
    // One refused call is not proof: ask once who is signed in.
    let asking = false;
    setSignedOutHandler(() => {
      if (asking || !signedIn.current) return;
      asking = true;
      void reload().finally(() => { asking = false; });
    });
    return () => setSignedOutHandler(() => {});
  }, [reload]);

  // The website's session slides forward through this call; without it the app would sign out 8 hours after the sign-in, in the middle of work.
  useEffect(() => {
    if (!me) return;
    let last = Date.now();
    const renew = () => {
      if (AppState.currentState !== 'active' || Date.now() - last < RENEW_MS) return;
      last = Date.now();
      api('/api/auth/session', { anonymous: true }).catch(() => { last = 0; });
      if (isUnlocked()) void touchSavedLogin(me);
    };
    const timer = setInterval(renew, 60_000);
    const sub = AppState.addEventListener('change', renew);
    return () => { clearInterval(timer); sub.remove(); };
  }, [me]);

  const signOut = useCallback(async (why?: string) => {
    await Promise.allSettled([...beforeSignOut].map((f) => f()));
    const ended = await endSession().then(() => true, () => false);
    // Ending the session has ended the saved login with it, unless that session had run out.
    await endSavedLogin(false);
    await forget();
    notice.set(why ?? (ended || !signedIn.current ? null : 'You are signed out on this phone. Flavrly could not be reached, so the session ends there by itself within 8 hours.'));
    keep(null);
    await forgetLock(); // after the screens: a signed-in person without one is asked to choose one
  }, [keep]);

  const setActiveRestaurant = useCallback(async (id: string) => {
    await setActive(id);
    setOpenRestaurant(id);
    clearLoads();
    clearBadges();
    setMe((m) => m && { ...m, activeRestaurantId: id });
  }, []);

  const value = useMemo(() => ({ me, ready, reload, signOut, setActiveRestaurant }), [me, ready, reload, signOut, setActiveRestaurant]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
