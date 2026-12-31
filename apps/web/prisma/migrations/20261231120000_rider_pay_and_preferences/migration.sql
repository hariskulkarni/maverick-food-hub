-- When a rider was paid for an order cancelled after pickup. Older cancelled trips were never paid and stay NULL.
ALTER TABLE "RiderAssignment" ADD COLUMN "cancelPaidAt" TIMESTAMP(3);

-- "Max batch size" was saved but never used, and its default of 1 would now stop the second-order offers every rider
-- gets today. Start from the platform's usual limit; riders can lower it.
ALTER TABLE "RiderPreferences" ALTER COLUMN "maxBatchSize" SET DEFAULT 2;
UPDATE "RiderPreferences" SET "maxBatchSize" = 2 WHERE "maxBatchSize" = 1;
