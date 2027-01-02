/** The words for everything the alarm can say and ring for. */
import type { AlertKind, Problem, Repeat, RingKind } from '@/modules/kitchen-alarm';

/** `good`: the green line of the alarm check. `bad`: the red one, also the banner over every screen. `fix`: the button that repairs it. */
export const PROBLEM: Record<Problem, { good: string; bad: string; fix: string }> = {
  signedOut: { good: 'Signed in', bad: 'This tablet is signed out. No order can ring here.', fix: 'Sign in again' },
  offline: { good: 'Connected to Flavrly', bad: 'No connection to Flavrly. New orders do not arrive here. Check the Wi-Fi.', fix: 'Try again' },
  stopped: { good: 'The alarm is running', bad: 'Android has stopped the alarm. No order can ring here.', fix: 'Start it again' },
  newOrderOff: { good: 'New orders have a sound', bad: 'The sound for new orders is switched off.', fix: 'Switch it on' },
  notifications: { good: 'Notifications are allowed', bad: 'Notifications are not allowed, so an order cannot show over other apps.', fix: 'Allow them' },
  channel: { good: 'Order notifications are switched on in Android', bad: 'The order notifications are switched off in Android.', fix: 'Open the settings' },
  fullScreen: { good: 'A new order can wake the screen', bad: 'A new order may not wake the screen.', fix: 'Allow it' },
  disturb: { good: 'Do Not Disturb lets the alarm through', bad: 'Do Not Disturb blocks the alarm.', fix: 'Open the settings' },
  volume: { good: 'The alarm volume is right', bad: 'The alarm volume of this tablet is turned down.', fix: 'Turn it up' },
  speaker: { good: 'A speaker was found', bad: 'No speaker was found. Check the cable or the Bluetooth speaker.', fix: 'Open the settings' },
  battery: { good: 'Battery saving leaves the alarm alone', bad: 'Battery saving may stop the alarm when the screen is off.', fix: 'Allow it to run' },
  exactAlarm: { good: 'Android wakes the app in time', bad: 'Android may wake the app too late.', fix: 'Allow it' },
  soundFailed: { good: 'The last sound played', bad: 'The last alarm sound could not be played. Choose another sound.', fix: 'Repair it' },
  speech: { good: 'The voice is ready', bad: 'This tablet has no voice for the chosen language.', fix: 'Get the voice' },
};

export const EVENT: Record<AlertKind, { title: string; about: string; icon: 'notifications' | 'hourglass' | 'close-circle' | 'bicycle' | 'create' | 'alarm' | 'cloud-offline' }> = {
  newOrder: { title: 'New order', about: 'Rings until somebody accepts or refuses the order, on any device.', icon: 'notifications' },
  waiting: { title: 'Nobody has answered', about: 'After 2 minutes, and louder after 5 minutes.', icon: 'hourglass' },
  cancelled: { title: 'Order cancelled', about: 'So that nobody goes on cooking it.', icon: 'close-circle' },
  riderArrived: { title: 'The rider is here', about: 'The rider stands at the counter for an order.', icon: 'bicycle' },
  changed: { title: 'Order changed', about: 'Somebody else changed its dishes or moved its ready time.', icon: 'create' },
  late: { title: 'Food is late', about: 'The time promised to the customer has passed.', icon: 'alarm' },
  offline: { title: 'No connection', about: 'No answer from Flavrly for 60 seconds, or the tablet is signed out.', icon: 'cloud-offline' },
};
export const ringTitle = (kind: RingKind) => (kind === 'signedOut' ? 'This tablet is signed out' : EVENT[kind].title);

export const repeatLabel = (r: Repeat) => (r === 'once' ? 'Once' : r === 0 ? 'Without a pause' : `Every ${r} seconds`);
