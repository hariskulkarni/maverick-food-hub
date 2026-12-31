-- Phone orders: staff take the order on a call and the caller pays by link. Additive only; existing orders become ONLINE.
-- CreateEnum
CREATE TYPE "OrderSource" AS ENUM ('ONLINE', 'PHONE');

-- CreateEnum
CREATE TYPE "PhoneOrderClosedReason" AS ENUM ('EXPIRED', 'CANCELLED', 'NOT_MINE');

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "source" "OrderSource" NOT NULL DEFAULT 'ONLINE';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "createdByPhoneOrder" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "PhoneOrder" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "callerName" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT NOT NULL,
    "sendCount" INTEGER NOT NULL DEFAULT 0,
    "lastSentAt" TIMESTAMP(3),
    "openedAt" TIMESTAMP(3),
    "closedReason" "PhoneOrderClosedReason",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PhoneOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PhoneOrder_orderId_key" ON "PhoneOrder"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "PhoneOrder_tokenHash_key" ON "PhoneOrder"("tokenHash");

-- CreateIndex
CREATE INDEX "PhoneOrder_restaurantId_createdAt_idx" ON "PhoneOrder"("restaurantId", "createdAt");

-- CreateIndex
CREATE INDEX "PhoneOrder_closedReason_expiresAt_idx" ON "PhoneOrder"("closedReason", "expiresAt");

-- AddForeignKey
ALTER TABLE "PhoneOrder" ADD CONSTRAINT "PhoneOrder_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Same as every other table: only the owner role (the app) can read it. No FORCE.
ALTER TABLE "PhoneOrder" ENABLE ROW LEVEL SECURITY;
