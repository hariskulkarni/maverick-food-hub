-- Saved login of the Flavrly Admin app. New empty columns only; "UserSession" already has row level security.
-- AlterTable
ALTER TABLE "UserSession" ADD COLUMN "signedInAt" TIMESTAMP(3),
ADD COLUMN "usedAt" TIMESTAMP(3),
ADD COLUMN "savedHash" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "UserSession_savedHash_key" ON "UserSession"("savedHash");

ALTER TABLE "UserSession" ENABLE ROW LEVEL SECURITY;
