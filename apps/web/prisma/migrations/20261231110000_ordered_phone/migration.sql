-- Phones that have already ordered, kept (as a keyed hash only) when the account is deleted or changes its number,
-- so that a first-order offer cannot be used again by registering anew.
CREATE TABLE "OrderedPhone" (
    "phoneHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderedPhone_pkey" PRIMARY KEY ("phoneHash")
);

-- Same as every other table: only the owner role (the app) can read it. No FORCE.
ALTER TABLE "OrderedPhone" ENABLE ROW LEVEL SECURITY;
