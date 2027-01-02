/**
 * Order alerts on this phone. The ringing itself is native (modules/order-watch) and works without Google's push
 * service. When the app has an Expo project and a Firebase file, the phone is also registered for pushes, which then
 * cover the time in which the order watch is off.
 */
import Constants from 'expo-constants';
import { requireOptionalNativeModule } from 'expo';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { api, API_BASE, APP_VERSION, USER_AGENT } from './api';
import { getLang, t } from './i18n';
import { isPlatform, type Me } from './session';
import { createStore } from './store';

export type AlertKind = 'order' | 'late' | 'sos' | 'booking' | 'approval' | 'other';
export type OrderSound = 'alarm' | 'bell' | 'siren';
export type PhoneSetting = 'notifications' | 'channel' | 'fullScreen' | 'battery' | 'disturb' | 'volume';
export interface AlertStatus {
  /** Switched on by the person; it can still be stopped by a `problem`. */
  wanted: boolean;
  running: boolean;
  user: string;
  problem: '' | 'signin' | 'refused';
  /** Time of the last answer of the server, 0 for none yet. */
  lastOk: number;
  notifications: boolean;
  /** The channel of new orders is still loud in the phone's settings. */
  channel: boolean;
  fullScreen: boolean;
  /** Free from battery saving. */
  battery: boolean;
  /** Do Not Disturb is on / blocks alarms too. */
  disturb: boolean;
  silentMode: boolean;
  /** Alarm volume, 0 to 1. */
  volume: number;
  canOfferTile: boolean;
}
interface OrderWatch {
  configure(base: string, userAgent: string, lang: string, sound: string, off: string[], device: string): void;
  start(user: string): boolean;
  stop(): void;
  forget(): void;
  handled(key: string): void;
  checkNow(): void;
  test(): void;
  status(): AlertStatus;
  takeOpened(): string | null;
  setShortcuts(list: { label: string; path: string; icon: 'orders' | 'add' | 'approve' | 'map' }[]): void;
  openSetting(name: PhoneSetting): void;
  offerTile(): void;
  addListener(event: 'onOpen', f: (e: { path: string }) => void): { remove(): void };
}
/** Null in a build without the module. */
export const orderWatch = requireOptionalNativeModule<OrderWatch>('OrderWatch');

// ── Choices, kept on this phone ─────────────────────────────────────────────
interface Choices { sound: OrderSound; off: AlertKind[] }
const KEY = 'alert_choices';
function saved(): Choices {
  try { return { sound: 'alarm', off: [], ...(JSON.parse(SecureStore.getItem(KEY) ?? '{}') as Partial<Choices>) }; } catch { return { sound: 'alarm', off: [] }; }
}
const choices = createStore<Choices>(saved());
export const useAlertChoices = choices.useValue;

/** What this account can be alerted about, the same as the server sends. */
export const kindsFor = (me: Me): AlertKind[] => isPlatform(me)
  ? [...(me.can.includes('ops:read') ? ['late' as const] : []), ...(me.can.includes('riders:write') ? ['sos' as const] : []), ...(me.can.includes('approvals:review') ? ['approval' as const] : []), 'other']
  : ['order', 'late', 'booking', 'sos', 'other'];

// ── This phone on the server, for pushes ────────────────────────────────────
let device = '';
/** Undefined while unknown. False: no push service in this build, or Google's service is missing on the phone. */
const push = createStore<boolean | undefined>(undefined);
export const usePushReady = push.useValue;

function configure() {
  const { sound, off } = choices.get();
  orderWatch?.configure(API_BASE, USER_AGENT, getLang(), sound, off, device);
}

export async function registerPhone() {
  const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
  if (!projectId) { push.set(false); return; }
  try {
    if (!(await Notifications.getPermissionsAsync()).granted) return;
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    const { sound, off } = choices.get();
    device = (await api<{ id: string }>('/api/app/admin/alerts/device', { json: { token, platform: 'android', appVersion: APP_VERSION, lang: getLang(), sound, off, watching: !!orderWatch?.status().running } })).id;
    push.set(true);
    configure();
  } catch {
    // The order watch does the work without it.
    push.set(false);
  }
}

export function setAlertChoices(change: Partial<Choices>) {
  choices.set({ ...choices.get(), ...change });
  SecureStore.setItemAsync(KEY, JSON.stringify(choices.get())).catch(() => {});
  configure();
  void registerPhone();
}

// ── On and off ──────────────────────────────────────────────────────────────
/** False when Android does not allow it now. */
export function startAlerts(me: Me): boolean {
  configure();
  const ok = orderWatch?.start(me.id) ?? false;
  void registerPhone();
  return ok;
}
export function stopAlerts() {
  orderWatch?.stop();
  void registerPhone(); // from now on a push may ring
}

/** After sign-in and at every start of the app. */
export function resumeAlerts(me: Me) {
  const s = orderWatch?.status();
  if (s?.user && s.user !== me.id) orderWatch?.forget();
  configure();
  if (s?.wanted && s.user === me.id && (!s.running || s.problem)) orderWatch?.start(me.id);
  void registerPhone();
  const can = (c: string) => me.can.includes(c);
  orderWatch?.setShortcuts(isPlatform(me)
    ? [{ label: t('Orders'), path: '/platform/orders', icon: 'orders' }, ...(can('approvals:review') ? [{ label: t('Approvals'), path: '/platform/approvals', icon: 'approve' as const }] : []), { label: t('Riders map'), path: '/platform/live', icon: 'map' }]
    : [{ label: t('Orders'), path: '/admin/orders', icon: 'orders' }, { label: t('Menu'), path: '/admin/menu', icon: 'add' }, { label: t('Riders map'), path: '/admin/live', icon: 'map' }]);
}

/** Before the session ends: this phone gets nothing more of this account. */
export async function forgetAlerts() {
  orderWatch?.forget();
  orderWatch?.setShortcuts([]);
  if (!device) return;
  device = '';
  await api('/api/app/admin/alerts/device', { method: 'DELETE', anonymous: true, timeoutMs: 5000 });
}

/** The order is open on the screen or was accepted here: stop ringing for it now, not at the next check. */
export const alertHandled = (orderId: string) => orderWatch?.handled(`order-${orderId}`);

/** The order watch answers for everything but 'other', so a push about the same thing stays silent. */
export function watchRingsFor(kind: unknown): boolean {
  const s = kind !== 'other' ? orderWatch?.status() : undefined;
  return !!s?.running && Date.now() - s.lastOk < 45_000;
}
