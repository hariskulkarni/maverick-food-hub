/**
 * The choices on the Sounds screen. What is saved, its limits and its playing are in modules/order-alarm (Sounds.kt),
 * which also works while this JavaScript does not run. Import nothing native here.
 */
export type SoundEvent = 'new' | 'changed' | 'cancelled' | 'messages';
export interface SoundChoice {
  event: SoundEvent;
  /** One of SOUNDS, 'silent', or 'own:<id>' for the rider's own sound. */
  sound: string;
  /** 1 to 5 */
  level: number;
  /** 0 off, 1 normal, 2 strong */
  vibration: number;
  /** Of the rider's own sound. */
  name: string;
  /** The rider's own sound is gone or damaged: the standard sound plays. */
  missing: boolean;
}
export type Refused = 'big' | 'unreadable' | 'broken' | 'quiet';

export const SOUNDS: { id: string; name: string }[] = [
  { id: 'alarm', name: 'Alarm' },
  { id: 'bell', name: 'Bell' },
  { id: 'siren', name: 'Siren' },
  { id: 'chime', name: 'Chime' },
  { id: 'falling', name: 'Falling tones' },
  { id: 'ping', name: 'Ping' },
  { id: 'beeps', name: 'Beeps' },
  { id: 'horn', name: 'Horn' },
];
export const VIBRATIONS = ['Off', 'Normal', 'Strong'];
export const LEVELS = [1, 2, 3, 4, 5];
/** Same as minLevel in Sounds.kt. */
export const minLevel = (event: SoundEvent) => (event === 'new' ? 3 : 1);

export const isOwn = (sound: string) => sound.startsWith('own:');

export const EVENT_TEXT: Record<SoundEvent, { title: string; about: string }> = {
  new: { title: 'New order', about: 'An order for you, a new order to claim, or a second order on your way.' },
  changed: { title: 'Order changed', about: 'The food of your order is ready, or your order went to another rider.' },
  cancelled: { title: 'Order cancelled', about: 'Stop the delivery.' },
  messages: { title: 'Messages and support', about: 'A message from staff, or an answer from support.' },
};

export const REFUSED_TEXT: Record<Refused, string> = {
  big: 'This file is larger than 10 MB. Choose a shorter sound.',
  unreadable: 'This sound cannot be played here. Choose another one.',
  broken: 'This sound cannot be played here. Choose another one.',
  quiet: 'There is nothing to hear in this file. Choose another one.',
};
