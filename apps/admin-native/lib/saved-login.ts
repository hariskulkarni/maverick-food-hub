/**
 * The saved login of this phone: a token that is good for one new session (server/saved-login.ts). It lies in the
 * store that the Keystore encrypts, is read only after an unlock or to end it, and goes nowhere but to the two
 * addresses below.
 */
import * as SecureStore from 'expo-secure-store';
import { api, ApiError } from './api';
import { guard } from './app-guard';
import { getLock, lockOn, readJson } from './app-lock';
import { signInWith } from './credentials';
import type { Me } from './session';
import { createStore } from './store';

const TOKEN = 'saved_login';
const WHO = 'saved_who';
const ROUTE = '/api/app/admin/saved-login';
/** `next` is set before it is sent: a repeat after a lost answer must send the same pair. */
interface Saved { token: string; next?: string }
/** For the lock screen, before anybody is signed in. Set as long as this phone has a saved login. */
export interface Who { id: string; name: string | null; email: string | null; restaurant: string | null }
const who = createStore(readJson<Who>(WHO));
export const useSavedWho = who.useValue;
export const getSavedWho = who.get;

export interface SavedState { saved: boolean; signedInAt: string; usedAt: string; endsAt: string }
const state = createStore<SavedState | null>(null);
export const useSavedState = state.useValue;

const write = (s: Saved) => SecureStore.setItemAsync(TOKEN, JSON.stringify(s));

/** Set by a full sign-in and by the person; kept until the server has answered. */
let wanted = false;
export const wantSavedLogin = () => { wanted = true; };

export async function wipeSavedLogin() {
  wanted = false;
  who.set(null);
  state.set(null);
  await Promise.allSettled([SecureStore.deleteItemAsync(TOKEN), SecureStore.deleteItemAsync(WHO)]);
}

const whoIs = (me: Me): Who => ({ id: me.id, name: me.name, email: me.email, restaurant: me.restaurants.find((r) => r.id === me.activeRestaurantId)?.name ?? null });

/** After each unlock and while the app is used: tells the server so, and brings both sides to the same state. */
export async function touchSavedLogin(me: Me) {
  try {
    if (wanted && guard && getLock()?.user === me.id && lockOn(getLock())) {
      const token = guard.random(32);
      await write({ token });
      try {
        await api(ROUTE, { json: { token }, anonymous: true });
        wanted = false;
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 403) throw e;
        await wipeSavedLogin(); // this account may have none
      }
    }
    const now = await api<SavedState>(ROUTE, { method: 'PATCH', anonymous: true });
    state.set(now);
    if (!now.saved) { if (!wanted && who.get()) await wipeSavedLogin(); return; }
    const next = whoIs(me);
    if (JSON.stringify(next) !== JSON.stringify(who.get())) { await SecureStore.setItemAsync(WHO, JSON.stringify(next)); who.set(next); }
  } catch {
    // Offline: the next round does it.
  }
}

/** Only after an unlock. 'ended' is for good; the others may work later. */
export async function openSavedLogin(): Promise<'ok' | 'ended' | 'network' | 'later'> {
  const s = readJson<Saved>(TOKEN);
  if (!s || !guard) { await wipeSavedLogin(); return 'ended'; }
  const next = s.next ?? guard.random(32);
  await write({ token: s.token, next });
  const no = await signInWith('saved-login', { token: s.token, next });
  if (no === 'ended') { await wipeSavedLogin(); return 'ended'; }
  if (no) return no === 'network' ? 'network' : 'later';
  await write({ token: next });
  return 'ok';
}

/** `bySession`: the session of this phone goes on, only the saved login ends. Else the token itself ends both. */
export async function endSavedLogin(bySession: boolean) {
  const s = bySession ? null : readJson<Saved>(TOKEN);
  if (bySession) await api(ROUTE, { method: 'DELETE', json: {} });
  else if (s) {
    // After a lost answer the server may know either of the two.
    for (const token of [s.token, s.next]) if (token) await api(ROUTE, { method: 'DELETE', json: { token }, anonymous: true, timeoutMs: 5000 }).catch(() => {});
  }
  await wipeSavedLogin();
}
