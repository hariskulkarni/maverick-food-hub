-- Saved printers of a branch, and the tickets waiting for a network printer. Additive only.
-- CreateEnum
CREATE TYPE "PrinterKind" AS ENUM ('USB', 'SERIAL', 'SYSTEM', 'NETWORK');

-- CreateEnum
CREATE TYPE "PrintJobStatus" AS ENUM ('WAITING', 'SENT', 'DONE', 'FAILED');

-- CreateTable
CREATE TABLE "Printer" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "PrinterKind" NOT NULL,
    "paper" TEXT NOT NULL DEFAULT '80',
    "kitchen" BOOLEAN NOT NULL DEFAULT true,
    "bill" BOOLEAN NOT NULL DEFAULT false,
    "kitchenDefault" BOOLEAN NOT NULL DEFAULT false,
    "billDefault" BOOLEAN NOT NULL DEFAULT false,
    "copies" INTEGER NOT NULL DEFAULT 1,
    "autoPrint" TEXT NOT NULL DEFAULT 'off',
    "autoSince" TIMESTAMP(3),
    "deviceId" TEXT,
    "deviceName" TEXT,
    "hardware" JSONB,
    "tokenHash" TEXT,
    "lastSeenAt" TIMESTAMP(3),
    "lastProblem" TEXT,
    "lastTestAt" TIMESTAMP(3),
    "lastTestOk" BOOLEAN,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Printer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PrintJob" (
    "id" TEXT NOT NULL,
    "printerId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "autoOrder" TEXT,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "bits" BYTEA,
    "status" "PrintJobStatus" NOT NULL DEFAULT 'WAITING',
    "tries" INTEGER NOT NULL DEFAULT 0,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PrintJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Printer_tokenHash_key" ON "Printer"("tokenHash");

-- CreateIndex
CREATE INDEX "Printer_branchId_idx" ON "Printer"("branchId");

-- CreateIndex
CREATE INDEX "PrintJob_printerId_createdAt_idx" ON "PrintJob"("printerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PrintJob_printerId_autoOrder_key" ON "PrintJob"("printerId", "autoOrder");

-- AddForeignKey
ALTER TABLE "Printer" ADD CONSTRAINT "Printer_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrintJob" ADD CONSTRAINT "PrintJob_printerId_fkey" FOREIGN KEY ("printerId") REFERENCES "Printer"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Same as every other table: only the owner role (the app) can read them. No FORCE.
ALTER TABLE "Printer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PrintJob" ENABLE ROW LEVEL SECURITY;
