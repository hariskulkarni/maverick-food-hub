-- Test Mode on the live site: its own keys and its own payments. Nothing here is linked to an order.
ALTER TYPE "IntegrationProvider" ADD VALUE 'RAZORPAY_TEST';

CREATE TABLE "RazorpayTestPayment" (
  "id" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "keyId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "amountPaise" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "gatewayOrderId" TEXT,
  "gatewayLinkId" TEXT,
  "linkUrl" TEXT,
  "gatewayPaymentId" TEXT,
  "refundedPaise" INTEGER NOT NULL DEFAULT 0,
  "refundStatus" TEXT,
  "signatureOkAt" TIMESTAMP(3),
  "paymentEventAt" TIMESTAMP(3),
  "refundEventAt" TIMESTAMP(3),
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RazorpayTestPayment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RazorpayTestPayment_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "RazorpayTestPayment_restaurantId_keyId_createdAt_idx" ON "RazorpayTestPayment"("restaurantId", "keyId", "createdAt");
