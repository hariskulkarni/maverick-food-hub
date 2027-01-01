/** The name of an identity document as the KYC screen shows it, so the translation is found. */
const NAMES: Record<string, string> = {
  AADHAAR: 'Aadhaar',
  DRIVING_LICENSE: 'Driving licence',
  VEHICLE_RC: 'Vehicle RC',
  VEHICLE_INSURANCE: 'Vehicle insurance',
  PAN_CARD: 'PAN card',
};

export const docName = (type: string) => NAMES[type] ?? type.replace(/_/g, ' ').toLowerCase();
