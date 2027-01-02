/** The one vocabulary of touch feedback. Each name is a meaning, so the same thing feels the same on every screen. */
import * as H from 'expo-haptics';

const android = (type: H.AndroidHaptics) => void H.performAndroidHapticsAsync(type).catch(() => {});
export const haptic = {
  /** A chip, tab or list choice. */
  select: () => android(H.AndroidHaptics.Segment_Tick),
  press: () => android(H.AndroidHaptics.Virtual_Key),
  on: () => android(H.AndroidHaptics.Toggle_On),
  off: () => android(H.AndroidHaptics.Toggle_Off),
  longPress: () => android(H.AndroidHaptics.Long_Press),
  /** The server accepted it. */
  done: () => android(H.AndroidHaptics.Confirm),
  /** The server refused it, or a field is wrong. */
  refused: () => android(H.AndroidHaptics.Reject),
  /** Before something that cannot be undone. */
  warn: () => void H.notificationAsync(H.NotificationFeedbackType.Warning).catch(() => {}),
};
