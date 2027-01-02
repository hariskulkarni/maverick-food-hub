/** Asks the server on launch and on return which build is live. Nobody is blocked because the question failed. */
import { useCallback, useEffect, useRef } from 'react';
import { AppState, Linking } from 'react-native';
import * as Application from 'expo-application';
import * as SecureStore from 'expo-secure-store';
import { api, API_BASE } from './api';
import { createStore } from './store';

interface Latest { versionName: string; versionCode: number; downloadUrl: string; releaseNotes: string | null; fileSize: number | null }
interface Answer { latest: Latest | null; updateAvailable: boolean; updateRequired: boolean }

const DISMISSED_KEY = 'update_dismissed_code';
const RECHECK_MS = 10 * 60_000;

const ask = () => api<Answer>(`/api/app/kitchen/latest?versionCode=${Application.nativeBuildVersion ?? ''}`, { anonymous: true });

/** Opens the file in the browser of the tablet. Asks again first: the link of a signed-in app is good for ten minutes only. False: the address is not on the server of this app, and nothing was opened. */
export async function openDownload(): Promise<boolean> {
  const { latest } = await ask();
  if (!latest) return true;
  if (!latest.downloadUrl.startsWith(`${API_BASE}/`)) return false;
  await Linking.openURL(latest.downloadUrl);
  return true;
}

const answers = createStore<Answer | null>(null);
const dismissedCode = createStore<string | null>((() => { try { return SecureStore.getItem(DISMISSED_KEY); } catch { return null; } })());

/** Asked for by hand: shows an update again that was dismissed before. */
export async function checkUpdate(): Promise<boolean> {
  const a = await ask();
  dismissedCode.set(null);
  answers.set(a);
  return a.updateAvailable;
}

export function useAppUpdate() {
  const answer = answers.useValue();
  const dismissed = dismissedCode.useValue();
  const last = useRef(0);

  useEffect(() => {
    const check = () => {
      if (Date.now() - last.current < RECHECK_MS) return;
      last.current = Date.now();
      ask().then(answers.set, () => {});
    };
    check();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') check(); });
    const timer = setInterval(check, 6 * 3_600_000); // a kitchen screen stays open for days
    return () => { sub.remove(); clearInterval(timer); };
  }, []);

  const code = String(answer?.latest?.versionCode ?? '');
  const dismiss = useCallback(() => { dismissedCode.set(code); SecureStore.setItemAsync(DISMISSED_KEY, code).catch(() => {}); }, [code]);
  return {
    latest: answer?.latest ?? null,
    required: !!answer?.updateRequired,
    offer: !!answer?.updateAvailable && !answer.updateRequired && dismissed !== code,
    dismiss,
  };
}
