/**
 * The alarm of the kitchen app. All of it is native (android/): it asks the server every 5 seconds and rings, also
 * without this JavaScript. Here are only the types and the calls for the screens. In a build without the native part
 * (Expo Go, tests) every call does nothing and the state says `available: false`.
 */
import { requireOptionalNativeModule } from 'expo';
import { useSyncExternalStore } from 'react';

// ── Types ───────────────────────────────────────────────────────────────────
/** What can ring, each with its own settings. 'waiting': a new order that nobody has answered for 2 minutes. */
export const ALERT_KINDS = ['newOrder', 'waiting', 'cancelled', 'riderArrived', 'changed', 'late', 'offline'] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];
/** 'signedOut' rings with the sound of 'offline', but always at full volume, also when 'offline' is switched off. */
export type RingKind = AlertKind | 'signedOut';

/** Each point of the alarm check, the most important first. In `state.problems`: red. Else: green. */
export const PROBLEMS = [
  'signedOut', // sign in again; until then no order can ring
  'offline', // no answer from the server for 60 seconds
  'stopped', // Android has ended the alarm service
  'newOrderOff', // the sound for new orders is switched off: needs the red banner on the board
  'notifications', // not allowed for this app
  'channel', // the notification channel of orders is switched off in Android
  'fullScreen', // the page over the lock screen is not allowed (Android 14 and later)
  'disturb', // Do Not Disturb blocks alarms too
  'volume', // Android's alarm volume is below half, or Android refused to raise it at the last ring
  'speaker', // no speaker found
  'battery', // battery saving may stop the app
  'exactAlarm', // Android may not wake the app at an exact time
  'soundFailed', // the last ring could not play the chosen sound
  'speech', // speaking is switched on, but the device has no voice for the language
] as const;
/** An order is lost when nobody hears these: they cannot be switched off, and `volume` stays at VOLUME_FLOOR or above. */
export const VITAL: readonly AlertKind[] = ['newOrder', 'waiting', 'offline'];
export const VOLUME_FLOOR = 50;
export type Problem = (typeof PROBLEMS)[number];

/** Seconds between two rings. 0: without a pause. */
export type Repeat = 'once' | 0 | 3 | 5 | 10 | 15;
export const REPEATS: readonly Repeat[] = ['once', 15, 10, 5, 3, 0];

export interface EventSettings {
  on: boolean;
  /** `id` of one of sounds() or of settings.ownSounds. */
  sound: string;
  /** 10 to 100: percent of the loudest the device can do. */
  volume: number;
  repeat: Repeat;
  vibrate: 'off' | 'normal' | 'strong';
}
export interface OwnSound { id: string; name: string; /** What is played of it, at most 30. */ seconds: number }
export interface AlarmSettings {
  /** True until somebody changes one of `events`: sounds as in the restaurant's kitchen settings. Set it to true to go back to them. */
  followRestaurant: boolean;
  events: Record<AlertKind, EventSettings>;
  boost: 'off' | 'loud' | 'extra';
  /** Only matters while a Bluetooth, USB or wired speaker is connected. 'connected' uses the built-in one when there is none. */
  output: 'both' | 'speaker' | 'connected';
  flashScreen: boolean;
  flashLight: boolean;
  /** "New order, number 42, 5 dishes". */
  speakOrders: boolean;
  /** One sentence after 2 and after 5 minutes without an answer. */
  speakWaiting: boolean;
  speechLang: 'en' | 'te' | 'hi';
  /** Read only: pickSound() adds one, removeSound() takes it away. */
  ownSounds: OwnSound[];
  /** Read only. */
  canVibrate: boolean;
}
export type AlarmSettingsChange = Partial<Omit<AlarmSettings, 'events' | 'ownSounds' | 'canVibrate'>> & { events?: Partial<Record<AlertKind, Partial<EventSettings>>> };

export interface AlarmState {
  /** False in a build without the native part. */
  available: boolean;
  running: boolean;
  /** Time (Date.now()) of the last good answer of the server; 0 for none yet. */
  lastOkAt: number;
  offline: boolean;
  signedOut: boolean;
  /** Orders that nobody has answered. */
  waiting: number;
  /** What rings now, also during the pauses between two rings. */
  ringing: RingKind | null;
  /** The ring is a test. */
  test: boolean;
  /** Seconds left of quiet(), or 0. A new order ends it at once. */
  quietFor: number;
  problems: Problem[];
}
export interface Sound { id: string; /** In the language given to start(). */ name: string; seconds: number }
export type PickResult = OwnSound | { error: 'cancelled' | 'tooBig' | 'unreadable' | 'noSpace' | 'noPicker' };
/** 'none': no saved login here. 'ended': over for good, ask for the password. 'later': no answer, try again. */
export type LoginResult = 'ok' | 'none' | 'ended' | 'later';

interface Native {
  start(base: string, lang: string): boolean;
  stop(): void;
  getState(): Omit<AlarmState, 'available'>;
  refresh(): void;
  quiet(seconds: number): void;
  sounds(): Sound[];
  getSettings(): AlarmSettings;
  setSettings(change: object): AlarmSettings;
  reset(): AlarmSettings;
  removeSound(id: string): AlarmSettings;
  tidySounds(): AlarmSettings;
  preview(sound: string, level: number, vibrate: string): void;
  stopSound(): void;
  test(kind: string, inSeconds: number): void;
  pickSound(kind: string, from: string): Promise<PickResult>;
  fix(problem: string): void;
  askPermission(): Promise<boolean>;
  saveLogin(base: string): Promise<boolean>;
  renewLogin(base: string): Promise<LoginResult>;
  endLogin(base: string): Promise<void>;
  hasSavedLogin(): boolean;
  addListener(event: 'onState', f: (state: Omit<AlarmState, 'available'>) => void): { remove(): void };
}
const native = requireOptionalNativeModule<Native>('KitchenAlarm');

// ── The alarm ───────────────────────────────────────────────────────────────
/**
 * After the sign-in and at every start of the app while somebody is signed in. Calling it again is harmless and also
 * repairs a stopped service. False: Android does not allow it now ('stopped' is then in `problems`).
 */
export const start = (o: { base: string; lang: string }): boolean => native?.start(o.base, o.lang) ?? false;
/** Only at the sign-out: afterwards nothing rings on this device. */
export const stop = (): void => native?.stop();

const NONE: AlarmState = { available: false, running: false, lastOkAt: 0, offline: false, signedOut: false, waiting: 0, ringing: null, test: false, quietFor: 0, problems: [] };
let last: AlarmState | null = null;
const read = (): AlarmState => (native ? { available: true, ...native.getState() } : NONE);
/** Asks the device anew, for example after coming back from an Android settings page. */
export const getState = (): AlarmState => (last = read());

const listeners = new Set<() => void>();
let source: { remove(): void } | null = null;
function subscribe(f: () => void) {
  listeners.add(f);
  if (!source && native) {
    // `last` may be old: nobody listened until now.
    last = read();
    source = native.addListener('onState', (s) => { last = { available: true, ...s }; listeners.forEach((l) => l()); });
  }
  return () => {
    listeners.delete(f);
    if (!listeners.size) { source?.remove(); source = null; }
  };
}
const snapshot = () => (last ??= read());
/** Draws again at every change, and about every 5 seconds because of `lastOkAt`. */
export const useAlarmState = (): AlarmState => useSyncExternalStore(subscribe, snapshot, () => NONE);

/** Ask the server now: after each accepted or refused order, so that the ring stops at once. */
export const refresh = (): void => native?.refresh();
/** Silence for what rings now. Something new rings at once. 0 ends the silence. */
export const quiet = (seconds: number): void => native?.quiet(seconds);

// ── Sounds and settings ─────────────────────────────────────────────────────
/** The built-in ones. For the others see settings.ownSounds. */
export const sounds = (): Sound[] => native?.sounds() ?? [];

const DEFAULTS: AlarmSettings = {
  followRestaurant: true,
  events: {
    newOrder: { on: true, sound: 'classic', volume: 100, repeat: 3, vibrate: 'normal' },
    waiting: { on: true, sound: 'alarm', volume: 100, repeat: 3, vibrate: 'normal' },
    cancelled: { on: true, sound: 'buzzer', volume: 100, repeat: 'once', vibrate: 'normal' },
    riderArrived: { on: true, sound: 'chime', volume: 80, repeat: 'once', vibrate: 'normal' },
    changed: { on: true, sound: 'doubleBell', volume: 100, repeat: 'once', vibrate: 'normal' },
    late: { on: true, sound: 'horn', volume: 100, repeat: 'once', vibrate: 'normal' },
    offline: { on: true, sound: 'siren', volume: 100, repeat: 15, vibrate: 'normal' },
  },
  boost: 'loud', output: 'both', flashScreen: false, flashLight: false,
  speakOrders: false, speakWaiting: true, speechLang: 'en', ownSounds: [], canVibrate: false,
};
export const getSettings = (): AlarmSettings => native?.getSettings() ?? DEFAULTS;
/** Give only what changes, also inside `events`. Answers with the settings as they are now. */
export const setSettings = (change: AlarmSettingsChange): AlarmSettings => native?.setSettings(change) ?? DEFAULTS;

/** Everything as after the install, own sounds included. */
export const reset = (): AlarmSettings => native?.reset() ?? DEFAULTS;
/** Plays a sound once at `level` (10 to 100), with the chosen boost and speaker. Does nothing while an order rings. */
export const preview = (e: Pick<EventSettings, 'sound' | 'volume' | 'vibrate'>): void => native?.preview(e.sound, e.volume, e.vibrate);
/** Ends a preview or a test. Never an order. */
export const stopSound = (): void => native?.stopSound();
/** Rings exactly as the real thing, page over the lock screen included, for 20 seconds. Works without a network. */
export const test = (kind: AlertKind, inSeconds = 0): void => native?.test(kind, inSeconds);
/**
 * Opens Android's file picker, or its list of ringtones, alarms and notification sounds. The sound is copied into the
 * app (up to 10 MB, and its first 30 seconds are played) and chosen for `kind`. It never leaves the tablet.
 */
export const pickSound = async (kind: AlertKind, from: 'file' | 'tablet'): Promise<PickResult> => native?.pickSound(kind, from) ?? { error: 'cancelled' };
/** Its events ring with their standard sound again. */
export const removeSound = (id: string): AlarmSettings => native?.removeSound(id) ?? DEFAULTS;
/** Deletes the own sounds that no event rings with. Not while somebody is choosing: one tap would lose the other sound. */
export const tidySounds = (): AlarmSettings => native?.tidySounds() ?? DEFAULTS;

/** Opens the Android page for this problem, or repairs it at once ('volume', 'stopped', 'newOrderOff'). Not for 'signedOut'. */
export const fix = (problem: Problem): void => native?.fix(problem);
/** Ask after the sign-in: whether the app may show notifications (Android 13 and later), and then, only the first time, to run without battery limits. */
export const askPermission = async (): Promise<boolean> => native?.askPermission() ?? false;

// ── Staying signed in ───────────────────────────────────────────────────────
// The saved login lies in the native part, because the alarm needs it while no JavaScript runs. Only the native part
// exchanges it, one at a time, and it never hands the token out. So the screens must not store one of their own.
/** After a sign-in with the password. False: not now, or this account may have none. */
export const saveLogin = async (o: { base: string }): Promise<boolean> => native?.saveLogin(o.base) ?? false;
/** After a 401, before the sign-in screen is shown. On 'ok' the cookie is new: send the request again. */
export const renewLogin = async (o: { base: string }): Promise<LoginResult> => native?.renewLogin(o.base) ?? 'none';
/** At the sign-out, before the cookies are cleared: ends it on the server too, and forgets it here in any case. */
export const endLogin = async (o: { base: string }): Promise<void> => { await native?.endLogin(o.base); };
export const hasSavedLogin = (): boolean => native?.hasSavedLogin() ?? false;
