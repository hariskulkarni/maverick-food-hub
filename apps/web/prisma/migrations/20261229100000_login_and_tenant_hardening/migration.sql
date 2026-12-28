-- Partner terms accepted at restaurant signup.
ALTER TABLE "Restaurant" ADD COLUMN "partnerTermsVersion" TEXT,
ADD COLUMN "partnerTermsAcceptedAt" TIMESTAMP(3);

-- Login codes: who asked, so the per-IP cap counts sends by their own time.
ALTER TABLE "OtpToken" ADD COLUMN "ipAddress" TEXT;
CREATE INDEX "OtpToken_ipAddress_createdAt_idx" ON "OtpToken"("ipAddress", "createdAt");
CREATE INDEX "OtpToken_createdAt_idx" ON "OtpToken"("createdAt");

-- Notifications: which restaurant a message was sent for.
ALTER TABLE "NotificationLog" ADD COLUMN "restaurantId" TEXT;
CREATE INDEX "NotificationLog_restaurantId_createdAt_idx" ON "NotificationLog"("restaurantId", "createdAt");
