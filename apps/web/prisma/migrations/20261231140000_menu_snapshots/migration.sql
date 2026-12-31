-- What each bulk menu action changed (import, bulk edit, copy, merge, reorder), so a restaurant can undo it.
-- CreateTable
CREATE TABLE "MenuSnapshot" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "actorId" TEXT,
    "summary" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MenuSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MenuSnapshot_branchId_createdAt_idx" ON "MenuSnapshot"("branchId", "createdAt");

-- AddForeignKey
ALTER TABLE "MenuSnapshot" ADD CONSTRAINT "MenuSnapshot_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Same as every other table: only the owner role (the app) can read it. No FORCE.
ALTER TABLE "MenuSnapshot" ENABLE ROW LEVEL SECURITY;
