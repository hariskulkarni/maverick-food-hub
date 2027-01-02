/** The language of the rider app: follows the phone at first, then the rider's choice; message boxes follow it. */
import path from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ saved: null as string | null, phone: 'en_IN', shown: [] as unknown[][], Alert: { alert: (..._: unknown[]) => {} } }));
const native = vi.hoisted(() => () => ({
  Alert: h.Alert,
  I18nManager: { getConstants: () => ({ localeIdentifier: h.phone }) },
}));
const store = vi.hoisted(() => () => ({ getItem: () => h.saved, setItemAsync: async (_: string, v: string) => void (h.saved = v) }));
// The packages of the app are there on a developer's computer, not in CI: two ways to the same stand-in.
vi.mock('react-native', native);
vi.mock('expo-secure-store', store);
vi.mock('../../../rider-native/node_modules/react-native', native);
vi.mock('../../../rider-native/node_modules/expo-secure-store', store);

// A plain string: the type check of the website has no React Native.
const APP: string = path.resolve(__dirname, '../../../rider-native/lib/i18n/index.ts');
const load = async () => {
  vi.resetModules();
  return import(APP);
};
const telugu = /[\u0c00-\u0c7f]/;

beforeEach(() => {
  Object.assign(h, { saved: null, phone: 'en_IN', shown: [] });
  h.Alert.alert = (...a) => void h.shown.push(a);
});

it('follows the phone, then the choice of the rider', async () => {
  expect((await load()).getLang()).toBe('en');
  h.phone = 'te_IN';
  const app = await load();
  expect(app.getLang()).toBe('te');
  app.setLang('en');
  expect((await load()).getLang()).toBe('en');
});

it('translates screens and message boxes, and leaves values alone', async () => {
  const app = await load();
  expect(app.t('Earnings')).toBe('Earnings');
  app.setLang('te');
  expect(app.t('Earnings')).toMatch(telugu);
  expect(app.localProps('Text', { children: 'Earnings' }).children).toMatch(telugu);
  expect(app.localProps('Text', { translate: 'no', children: 'Earnings' }).children).toBe('Earnings');
  // Telugu is taller than an English line height; English and the style itself stay as they are.
  const style = { fontSize: 13, lineHeight: 18 };
  expect(app.localProps('Text', { style, children: 'Earnings' }).style).toEqual([style, { lineHeight: undefined, letterSpacing: undefined }]);
  expect(app.localProps('Text', { style, translate: 'no', children: 'Earnings' }).style).toBe(style);
  const press = () => {};
  h.Alert.alert('Earnings', undefined, [{ text: 'Cancel', style: 'cancel', onPress: press }]);
  expect(h.shown[0]![0]).toMatch(telugu);
  expect(h.shown[0]![2]).toEqual([{ text: expect.stringMatching(telugu), style: 'cancel', onPress: press }]);
});
