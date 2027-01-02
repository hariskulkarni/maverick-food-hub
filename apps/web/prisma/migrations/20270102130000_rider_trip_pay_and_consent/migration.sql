-- Staff decision on a trip that failed after pickup: PAID or RIDER_FAULT. Null: not decided, or not such a trip.
ALTER TABLE "RiderAssignment" ADD COLUMN "failedTripPay" TEXT;
-- The restaurant that asked this rider to ride only for it. Null: no open question.
ALTER TABLE "RiderProfile" ADD COLUMN "dedicatedAskedRestaurantId" TEXT;
