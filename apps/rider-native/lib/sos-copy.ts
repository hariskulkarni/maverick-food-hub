/**
 * What the app may say about an SOS. Built only from what the server reports
 * (`alert.delivery`), never from the fact that a button was pressed.
 */
import { Alert, Linking } from 'react-native';
import type { SosAlert } from './api-safety';

/** Open the dialler on 112. The rider presses call; nothing is dialled for them. */
export function call112() {
  Linking.openURL('tel:112').catch(() => Alert.alert('Call 112', 'Open your phone app and dial 112.'));
}

export function sosStatusText(alert: SosAlert): string {
  const d = alert.delivery;
  if (!d || !d.attempted) return 'Your SOS is saved. We are still trying to alert people. Call 112 now if you are in danger.';
  if (d.acknowledgedAt) return 'A Flavrly team member has seen your SOS. Call 112 if you are in danger.';
  const parts: string[] = [];
  parts.push(
    d.staffReached > 0
      ? 'An alert was sent to the Flavrly team, but nobody has confirmed seeing it yet.'
      : 'We could NOT reach the Flavrly team.'
  );
  if (d.contactsReached > 0) {
    parts.push(`A text was sent to ${d.contactsReached} emergency contact${d.contactsReached === 1 ? '' : 's'}.`);
  } else {
    parts.push(d.contactsConfigured > 0 ? 'Your emergency contacts could NOT be texted. Call them yourself.' : 'You have no emergency contacts saved.');
  }
  parts.push('Call 112 now if you are in danger.');
  return parts.join(' ');
}
