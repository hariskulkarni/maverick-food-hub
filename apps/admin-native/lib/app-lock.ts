/** The app lock: fingerprint, face or the phone's own PIN, at the start and after five minutes in the background. */
import { AppState } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { createStore } from './store';
import { t } from './i18n';

const KEY = 'app_lock';
const AWAY_MS = 5 * 60_000;

function firstValue() {
  try { return SecureStore.getItem(KEY) !== 'off'; } catch { return true; }
}
const wanted = createStore(firstValue());
const unlocked = createStore(false);
export const useLockWanted = wanted.use;
export const useUnlocked = unlocked.use;
/** After a full sign-in there is nothing left to ask. */
export const setUnlocked = unlocked.set;

/** False on a phone without a screen lock: there is nothing to ask for. */
export const lockSupported = async () => (await LocalAuthentication.getEnrolledLevelAsync()) !== LocalAuthentication.SecurityLevel.NONE;

/** Shows the phone's own question. */
export const askOwner = async () =>
  (await LocalAuthentication.authenticateAsync({ promptMessage: t('Open Flavrly Admin'), biometricsSecurityLevel: 'weak', cancelLabel: t('Cancel') })).success;

/** Switching it on or off needs the same proof as opening the app. */
export async function setLockWanted(on: boolean): Promise<boolean> {
  if (!(await askOwner())) return false;
  await SecureStore.setItemAsync(KEY, on ? 'on' : 'off');
  wanted.set(on);
  return true;
}

let left: number | null = null;
AppState.addEventListener('change', (s) => {
  if (s === 'background') left = Date.now();
  else if (s === 'active' && left !== null) {
    const away = Date.now() - left;
    left = null;
    if (wanted.get() && (away > AWAY_MS || away < 0)) unlocked.set(false); // below 0: somebody set the clock back
  }
});
