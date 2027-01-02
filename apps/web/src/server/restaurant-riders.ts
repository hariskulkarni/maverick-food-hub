import { prisma } from './db';
import { isBicycle, MOTOR_KYC_TYPES } from './rider-kyc-gate';
import { recordStatusEvents } from './rider-insights/status-events';

/** A rider who already belongs to this restaurant: attached to one of its branches, or dedicated to it. */
export function ridesFor(restaurantId: string) {
  return { OR: [{ dedicatedRestaurantId: restaurantId }, { branch: { restaurantId } }] };
}

/** Same answer whoever the number belongs to, so it reveals nothing about that person. */
export const PHONE_TAKEN_BY_ACCOUNT =
  'That number already has a Flavrly account, so it cannot be added here. Ask the person to use a different mobile number, or contact Flavrly support.';

/**
 * Sets the branch and vehicle of a rider. From a bicycle to a motor vehicle, older licence, RC and insurance
 * papers stop counting: the rider goes offline (an order they carry stays theirs) and uploads them again.
 */
export async function setRiderVehicle(riderId: string, data: { branchId: string; vehicleType: string; vehicleNumber?: string | null }) {
  const wentOffline = await prisma.$transaction(async (tx) => {
    const before = await tx.riderProfile.findUniqueOrThrow({ where: { id: riderId }, select: { vehicleType: true, isOnline: true } });
    const needsPapers = isBicycle(before.vehicleType) && !isBicycle(data.vehicleType);
    await tx.riderProfile.update({ where: { id: riderId }, data: { ...data, ...(needsPapers ? { isOnline: false } : {}) } });
    if (needsPapers) {
      await tx.riderKycDocument.updateMany({ where: { riderId, type: { in: MOTOR_KYC_TYPES }, status: 'APPROVED' }, data: { status: 'EXPIRED', reviewedAt: new Date() } });
    }
    return needsPapers && before.isOnline;
  });
  if (wentOffline) await recordStatusEvents([{ riderId, type: 'OFFLINE', source: 'vehicle_change' }]);
}
