-- Date of birth (riders must be 18), and the mark that a suspension is only a pause of rider work.
ALTER TABLE "RiderApplication" ADD COLUMN "dateOfBirth" DATE;
ALTER TABLE "RiderProfile" ADD COLUMN "pausedAt" TIMESTAMP(3);

CREATE TABLE "RiderBirthDate" (
    "riderId" TEXT NOT NULL,
    "dateOfBirth" DATE NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RiderBirthDate_pkey" PRIMARY KEY ("riderId")
);
ALTER TABLE "RiderBirthDate" ADD CONSTRAINT "RiderBirthDate_riderId_fkey" FOREIGN KEY ("riderId") REFERENCES "RiderProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RiderBirthDate" ENABLE ROW LEVEL SECURITY;

-- The rider agreement accepted at sign-up, copied to the rider on approval. Language: en or te.
ALTER TABLE "RiderApplication" ADD COLUMN "agreementVersion" TEXT;
ALTER TABLE "RiderApplication" ADD COLUMN "agreementAt" TIMESTAMP(3);
ALTER TABLE "RiderApplication" ADD COLUMN "agreementLanguage" TEXT;
ALTER TABLE "RiderProfile" ADD COLUMN "agreementLanguage" TEXT;
