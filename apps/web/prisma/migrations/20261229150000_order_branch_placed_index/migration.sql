-- The restaurant boards read the newest orders of one branch every few seconds.
CREATE INDEX IF NOT EXISTS "Order_branchId_placedAt_idx" ON "Order"("branchId", "placedAt");
