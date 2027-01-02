/**
 * The one way a rider becomes dedicated to a restaurant, and the way back. Staff only ask; the change is made when
 * the rider says yes (POST /api/rider/dedicated).
 */
import type { RiderProfile } from '@prisma/client';
import { prisma } from './db';
import { CASH_BEFORE_DEDICATED_ERROR, codCashInHand } from './rider-cod';
import { tellRider } from './rider-messaging';

export const DEDICATED_WAIT_DAYS = 7;
export const dedicatedWaitStart = () => new Date(Date.now() - DEDICATED_WAIT_DAYS * 86_400_000);

type Rider = Pick<RiderProfile, 'id' | 'approvedAt' | 'riderType' | 'dedicatedRestaurantId' | 'dedicatedAskedRestaurantId'> & {
  user: { deletedAt: Date | null; suspendedAt: Date | null };
};

/** Why this rider cannot be asked for this restaurant now, or null. Show it only to staff who already know the rider. */
async function whyNotAsk(rider: Rider, restaurantId: string): Promise<{ error: string } | null> {
  if (!rider.approvedAt) return { error: 'This rider has not been approved by the platform yet.' };
  if (rider.user.deletedAt || rider.user.suspendedAt) return { error: 'The account of this rider is not active.' };
  if (rider.riderType === 'DEDICATED') {
    return rider.dedicatedRestaurantId === restaurantId
      ? { error: 'This rider already rides only for this restaurant.' }
      : { error: 'This rider is already dedicated to another restaurant.' };
  }
  if (rider.dedicatedAskedRestaurantId === restaurantId) return { error: 'This rider was already asked and has not answered yet.' };
  const saidNo = await prisma.auditLog.findFirst({
    where: {
      action: 'rider.dedicated.answer', entityType: 'RiderProfile', entityId: rider.id, restaurantId,
      createdAt: { gt: dedicatedWaitStart() }, after: { path: ['accepted'], equals: false },
    },
    select: { id: true },
  });
  if (saidNo) return { error: 'This rider said no. You can ask again 7 days after that answer.' };
  return (await codCashInHand(prisma, rider.id)) > 0 ? { error: CASH_BEFORE_DEDICATED_ERROR } : null;
}

/** Asks the rider. Returns why not, or the message on its way to the rider (false: it was not sent). */
export async function askToBeDedicated(
  rider: Rider,
  restaurant: { id: string; name: string },
): Promise<{ error: string } | { told: Promise<boolean> }> {
  const problem = await whyNotAsk(rider, restaurant.id);
  if (problem) return problem;
  const { count } = await prisma.riderProfile.updateMany({
    where: { id: rider.id, riderType: 'FLEET', dedicatedAskedRestaurantId: rider.dedicatedAskedRestaurantId },
    data: { dedicatedAskedRestaurantId: restaurant.id },
  });
  if (count === 0) return { error: 'This rider was just asked or changed. Refresh the page.' };
  return {
    told: tellRider(
      rider.id,
      `${restaurant.name} asks you to ride only for them. You would then get orders only from them or their group. You may say no. To answer, sign in at flavrly.in/rider and open Home.`,
    ),
  };
}

/** Back to the fleet. False: the rider is no longer dedicated to this restaurant. */
export async function endDedicated(riderId: string, restaurant: { id: string; name: string }): Promise<boolean> {
  const { count } = await prisma.riderProfile.updateMany({
    where: { id: riderId, riderType: 'DEDICATED', dedicatedRestaurantId: restaurant.id },
    data: { riderType: 'FLEET', dedicatedRestaurantId: null, dedicatedAskedRestaurantId: null },
  });
  if (count === 0) return false;
  await tellRider(
    riderId,
    `You no longer ride only for ${restaurant.name}. You are a Flavrly fleet rider again and can get orders from many restaurants. From now on, hand the cash from customers to Flavrly.`,
  );
  return true;
}
