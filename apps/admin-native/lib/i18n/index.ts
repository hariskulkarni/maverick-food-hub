/**
 * The language of the app. Text is translated where it is shown, by the JSX runtime beside this file;
 * nothing that is saved, compared or sent changes. See docs/TRANSLATIONS.md.
 */
import { useSyncExternalStore } from 'react';
import { Alert, I18nManager } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import te from './te.json';
import { Translator } from './translate';

export type AppLang = 'en' | 'te';
export const APP_LANGS: { code: AppLang; name: string }[] = [
  { code: 'en', name: 'English' },
  { code: 'te', name: 'తెలుగు' },
];
const KEY = 'app_lang';

function firstLang(): AppLang {
  try {
    const saved = SecureStore.getItem(KEY);
    if (saved === 'en' || saved === 'te') return saved;
  } catch {
    // Unreadable store: follow the phone.
  }
  return /^te([^a-z]|$)/i.test(I18nManager.getConstants().localeIdentifier ?? '') ? 'te' : 'en';
}

let lang = firstLang();
let telugu: Translator | undefined;
const active = () => (lang === 'te' ? (telugu ??= new Translator(te)) : undefined);
const listeners = new Set<() => void>();

export const getLang = () => lang;
export function setLang(next: AppLang) {
  lang = next;
  SecureStore.setItemAsync(KEY, next).catch(() => {});
  listeners.forEach((l) => l());
}
export const useLang = () =>
  useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, getLang);

/** For text that does not pass through JSX. */
export const t = (text: string): string => active()?.text(text) ?? text;
export const localProps = <P extends Record<string, unknown>>(type: unknown, props: P): P => active()?.props(type, props) ?? props;

// Every message box of the app.
const show = Alert.alert;
Alert.alert = (title, message, buttons, options) =>
  show(title && t(title), message && t(message), buttons?.map((b) => ({ ...b, text: b.text && t(b.text) })), options);

declare module 'react-native' {
  interface TextProps {
    /** `no`: written by a person (a name, a message), so never translated. */
    translate?: 'no';
  }
}
