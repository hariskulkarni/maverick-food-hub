-- SOS alerts: who acknowledged, and what each alert channel really did.
ALTER TABLE "SosAlert"
  ADD COLUMN "acknowledgedAt" TIMESTAMP(3),
  ADD COLUMN "acknowledgedById" TEXT,
  ADD COLUMN "channelOutcomes" JSONB,
  ADD COLUMN "lastAlertedAt" TIMESTAMP(3),
  ADD COLUMN "alertRounds" INTEGER NOT NULL DEFAULT 0;

-- Rider privacy: consent version + time per notice, and the deletion request.
ALTER TABLE "RiderProfile"
  ADD COLUMN "kycConsentVersion" TEXT,
  ADD COLUMN "kycConsentAt" TIMESTAMP(3),
  ADD COLUMN "locationConsentVersion" TEXT,
  ADD COLUMN "locationConsentAt" TIMESTAMP(3),
  ADD COLUMN "deletionRequestedAt" TIMESTAMP(3);
