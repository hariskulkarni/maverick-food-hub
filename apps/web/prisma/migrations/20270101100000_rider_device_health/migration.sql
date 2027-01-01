-- Rider device health and the rider agreement. Additive: nullable columns only.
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
