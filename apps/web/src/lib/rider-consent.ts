/**
 * Rider privacy notices. The version + time a rider accepted are stored on
 * RiderProfile and in the audit log. Change a notice → change its version, and
 * riders are asked again.
 */
export type RiderConsentKind = 'kyc' | 'location';

export const RIDER_CONSENT: Record<RiderConsentKind, { version: string; title: string; points: string[]; accept: string }> = {
  kyc: {
    version: '2026-12-29',
    title: 'Before you upload your documents',
    points: [
      'We collect your document number, a photo or PDF of the document, and its dates.',
      'We use them only to confirm who you are and that you may ride: identity, licence, vehicle and insurance checks.',
      'Files are stored privately. Only you and the Flavrly team that reviews riders can open them. Document numbers are encrypted.',
      'PAN and licence numbers may be checked with an identity verification service.',
      'Aadhaar is your choice. You can give your PAN card instead, or an Aadhaar image with the first 8 digits hidden.',
      'You can ask us to delete your account and documents at any time from your Profile page.',
    ],
    accept: 'I agree to Flavrly using my documents for these checks',
  },
  location: {
    version: '2026-12-29',
    title: 'Location while you are online',
    points: ['The full notice is the "Location while you\'re online" screen in the rider app.'],
    accept: 'Continue',
  },
};

/** Subject of the support ticket opened by a deletion request; staff tools look for it. */
export const DELETION_TICKET_SUBJECT = 'Delete my rider account and documents';
