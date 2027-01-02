/**
 * KYC gate for rider work (P1-14).
 *
 * A rider may go online / claim / be assigned orders only when every REQUIRED
 * document type is APPROVED and not past its expiry date: it counts through
 * that day (IST) and not one day longer. An order already accepted is never
 * blocked. Controlled by the platform setting `riderKycGate`
 * (default ON — toggle via PATCH /api/platform/rider-settings).
 *
 * Required: one identity document (Aadhaar OR PAN card: Aadhaar is never the
 * only way), driving licence, vehicle RC, vehicle insurance. A bicycle needs
 * only the identity document.
 */
import type { KycDocumentStatus, KycDocumentType } from '@prisma/client';
import { prisma } from './db';
import { getRiderKycGate } from './platform-settings';
import { istStartOfDay } from '@/lib/ist';

/** Either one proves identity. AADHAAR stands for this slot in `blockingTypes`. */
export const IDENTITY_KYC_TYPES: KycDocumentType[] = ['AADHAAR', 'PAN_CARD'];

/** Papers that only a motor vehicle needs. */
export const MOTOR_KYC_TYPES: KycDocumentType[] = ['DRIVING_LICENSE', 'VEHICLE_RC', 'VEHICLE_INSURANCE'];

export const REQUIRED_KYC_TYPES: KycDocumentType[] = ['AADHAAR', ...MOTOR_KYC_TYPES];

/** Any other value, also an unknown one, counts as a motor vehicle. */
export const isBicycle = (vehicleType: string) => vehicleType === 'BICYCLE';

export const kycTypeNeeded = (type: KycDocumentType, vehicleType: string) => !isBicycle(vehicleType) || !MOTOR_KYC_TYPES.includes(type);

const LABELS: Record<KycDocumentType, string> = {
  AADHAAR: 'Aadhaar card',
  DRIVING_LICENSE: 'Driving licence',
  VEHICLE_RC: 'Vehicle RC',
  VEHICLE_INSURANCE: 'Vehicle insurance',
  PAN_CARD: 'PAN card',
};

export function kycTypeLabel(type: KycDocumentType): string {
  return LABELS[type] ?? type;
}

export interface KycGateResult {
  enforced: boolean;
  /** Pre-launch test rider: gate waived (it can only ever get test orders). */
  testAccountExempt?: true;
  canGoOnline: boolean;
  blockingTypes: KycDocumentType[];
  message: string | null;
}

type GateDoc = { type: KycDocumentType; status: KycDocumentStatus; expiresOn: Date | null };

/** Pure evaluation — exported for tests. */
export function evaluateKycGate(docs: GateDoc[], enforced: boolean, vehicleType: string, now: Date = new Date()): KycGateResult {
  const today = istStartOfDay(now);
  const byType = new Map(docs.map((d) => [d.type, d]));
  const valid = (t: KycDocumentType) => {
    const d = byType.get(t);
    return d?.status === 'APPROVED' && !(d.expiresOn && d.expiresOn < today);
  };
  const blockingTypes = REQUIRED_KYC_TYPES.filter((t) => kycTypeNeeded(t, vehicleType)).filter((t) => (t === 'AADHAAR' ? !IDENTITY_KYC_TYPES.some(valid) : !valid(t)));
  if (!enforced) return { enforced, canGoOnline: true, blockingTypes, message: null };
  const ok = blockingTypes.length === 0;
  return {
    enforced,
    canGoOnline: ok,
    blockingTypes,
    message: ok
      ? null
      : `Your KYC is incomplete: ${blockingTypes.map((t) => (t === 'AADHAAR' ? 'Aadhaar card or PAN card' : kycTypeLabel(t))).join(', ')} must be uploaded and approved before you can go online.`,
  };
}

/**
 * A pre-launch test rider (User.isTestAccount, server/test-accounts.ts) has no
 * real documents. The gate is waived for it because test isolation
 * (rider-sourcing.testIsolationAllows) already guarantees such a rider can only
 * ever be offered, claim or be assigned TEST orders — so the waiver never
 * applies to a real order. Every waived evaluation is reported via
 * `testAccountExempt`.
 */
export async function riderKycGate(riderId: string, now: Date = new Date()): Promise<KycGateResult> {
  const [enforced, docs, profile] = await Promise.all([
    getRiderKycGate(),
    prisma.riderKycDocument.findMany({ where: { riderId }, select: { type: true, status: true, expiresOn: true } }),
    prisma.riderProfile.findUnique({ where: { id: riderId }, select: { vehicleType: true, user: { select: { isTestAccount: true } } } }),
  ]);
  const result = evaluateKycGate(docs, enforced, profile?.vehicleType ?? 'BIKE', now);
  if (profile?.user.isTestAccount && !result.canGoOnline) {
    return { ...result, canGoOnline: true, message: null, testAccountExempt: true };
  }
  return result;
}
