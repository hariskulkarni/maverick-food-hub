/** Asks the server on launch and on return which build is live. Nobody is blocked because the question failed. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';
import * as Application from 'expo-application';
import * as SecureStore from 'expo-secure-store';
import { api, API_BASE } from './api';

interface Latest { versionName: string; versionCode: number; downloadUrl: string; releaseNotes: string | null; fileSize: number | null }
interface Answer { latest: Latest | null; updateAvailable: boolean; updateRequired: boolean }

const DISMISSED_KEY = 'update_dismissed_code';
const RECHECK_MS = 10 * 60_000;

const ask = () => api<Answer>(`/api/app/admin/latest?versionCode=${Application.nativeBuildVersion ?? ''}`, { anonymous: true });

/** Opens the file in the phone's browser. Asks again first: the link of a signed-in app is good for ten minutes only. False: the address is not on the server of this app, and nothing was opened. */
export async function openDownload(): Promise<boolean> {
  const { latest } = await ask();
  if (!latest) return true;
  if (!latest.downloadUrl.startsWith(`${API_BASE}/`)) return false;
  await Linking.openURL(latest.downloadUrl);
  return true;
}

export function useAppUpdate() {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [dismissed, setDismissed] = useState(() => { try { return SecureStore.getItem(DISMISSED_KEY); } catch { return null; } });
  const last = useRef(0);

  useEffect(() => {
    const check = () => {
      if (Date.now() - last.current < RECHECK_MS) return;
      last.current = Date.now();
      ask().then(setAnswer, () => {});
    };
    check();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') check(); });
    return () => sub.remove();
  }, []);

  const code = String(answer?.latest?.versionCode ?? '');
  const dismiss = useCallback(() => { setDismissed(code); SecureStore.setItemAsync(DISMISSED_KEY, code).catch(() => {}); }, [code]);
  return {
    latest: answer?.latest ?? null,
    required: !!answer?.updateRequired,
    offer: !!answer?.updateAvailable && !answer.updateRequired && dismissed !== code,
    dismiss,
  };
}
