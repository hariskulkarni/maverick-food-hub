-- Orders placed while the platform runs in payment test mode. Existing orders are real.
ALTER TABLE "Order" ADD COLUMN "isTest" BOOLEAN NOT NULL DEFAULT false;
