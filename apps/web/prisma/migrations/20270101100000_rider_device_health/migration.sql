-- Rider device health, the rider agreement, and the alert for a locked delivery code.
-- Additive: nullable columns and one enum value.
ALTER TYPE "EscalationType" ADD VALUE 'DELIVERY_CODE_LOCKED';
ALTER TABLE "RiderDeviceSnapshot"
  ADD COLUMN "locationPermission" TEXT,
  ADD COLUMN "preciseLocation" BOOLEAN,
  ADD COLUMN "gpsOn" BOOLEAN,
  ADD COLUMN "powerSaver" BOOLEAN,
  ADD COLUMN "batteryOptimised" BOOLEAN,
  ADD COLUMN "notifications" BOOLEAN,
  ADD COLUMN "queued" INTEGER;
ALTER TABLE "RiderHeartbeat" ADD COLUMN "lastAccuracyM" DOUBLE PRECISION;
ALTER TABLE "DeliveryLocationPing" ADD COLUMN "accuracyM" DOUBLE PRECISION;
ALTER TABLE "RiderProfile"
  ADD COLUMN "agreementVersion" TEXT,
  ADD COLUMN "agreementAt" TIMESTAMP(3);
