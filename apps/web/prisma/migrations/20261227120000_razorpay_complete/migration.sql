-- Razorpay completion. Additive only: nullable columns, two new tables, new indexes.
-- Before deploying, this must return no rows (else the partial unique index fails):
--   SELECT "orderId", count(*) FROM "Payment"
--   WHERE "providerName" = 'razorpay' AND "status" = 'CAPTURED' GROUP BY 1 HAVING count(*) > 1;
ALTER TABLE "Payment"
  ADD COLUMN "gatewayPaymentId" TEXT,
  ADD COLUMN "gatewayKeyId" TEXT,
  ADD COLUMN "credentialOwnerId" TEXT,
  ADD COLUMN "gatewayLinkId" TEXT,
  ADD COLUMN "extraCapturedAt" TIMESTAMP(3),
  ADD COLUMN "gatewayFeePaise" INTEGER,
  ADD COLUMN "gatewayTaxPaise" INTEGER,
  ADD COLUMN "settlementId" TEXT,
  ADD COLUMN "settlementUtr" TEXT,
  ADD COLUMN "settledAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "Payment_providerName_gatewayPaymentId_key" ON "Payment"("providerName", "gatewayPaymentId");
CREATE INDEX "Payment_gatewayLinkId_idx" ON "Payment"("gatewayLinkId");
CREATE INDEX "Payment_settlementId_idx" ON "Payment"("settlementId");

-- Backstop for the capture writer: one captured Razorpay payment per order. Prisma cannot express it.
CREATE UNIQUE INDEX "Payment_one_razorpay_capture_per_order"
  ON "Payment"("orderId") WHERE "providerName" = 'razorpay' AND "status" = 'CAPTURED';

CREATE TABLE "RazorpayDispute" (
  "id" TEXT NOT NULL,
  "credentialOwnerId" TEXT NOT NULL,
  "gatewayPaymentId" TEXT NOT NULL,
  "paymentId" TEXT,
  "orderId" TEXT,
  "amountPaise" INTEGER NOT NULL,
  "amountDeductedPaise" INTEGER NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "phase" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "reasonCode" TEXT,
  "respondBy" TIMESTAMP(3),
  "alertedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RazorpayDispute_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RazorpayDispute_credentialOwnerId_status_respondBy_idx" ON "RazorpayDispute"("credentialOwnerId", "status", "respondBy");
CREATE INDEX "RazorpayDispute_paymentId_idx" ON "RazorpayDispute"("paymentId");

CREATE TABLE "RazorpaySettlement" (
  "id" TEXT NOT NULL,
  "credentialOwnerId" TEXT NOT NULL,
  "amountPaise" INTEGER NOT NULL,
  "feesPaise" INTEGER NOT NULL DEFAULT 0,
  "taxPaise" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL,
  "utr" TEXT,
  "gatewayCreatedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RazorpaySettlement_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RazorpaySettlement_credentialOwnerId_gatewayCreatedAt_idx" ON "RazorpaySettlement"("credentialOwnerId", "gatewayCreatedAt");

-- A retried POST /api/orders must return the first order, not create a second one.
ALTER TABLE "Order" ADD COLUMN "clientRequestId" TEXT;
CREATE UNIQUE INDEX "Order_customerId_clientRequestId_key" ON "Order"("customerId", "clientRequestId");
