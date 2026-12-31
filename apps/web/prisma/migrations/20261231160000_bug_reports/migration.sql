-- "Report a bug": what people send, and the read-only keys that fetch it. New tables only.
-- CreateTable
CREATE TABLE "BugReport" (
    "id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "area" TEXT NOT NULL,
    "role" TEXT,
    "userId" TEXT,
    "restaurantId" TEXT,
    "branchId" TEXT,
    "path" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "contact" TEXT,
    "fingerprint" TEXT NOT NULL,
    "context" JSONB NOT NULL,
    "serverErrors" JSONB NOT NULL,
    "screenshotRef" TEXT,
    "release" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BugReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BugReportKey" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),

    CONSTRAINT "BugReportKey_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BugReport_status_createdAt_idx" ON "BugReport"("status", "createdAt");

-- CreateIndex
CREATE INDEX "BugReport_createdAt_idx" ON "BugReport"("createdAt");

-- CreateIndex
CREATE INDEX "BugReport_fingerprint_idx" ON "BugReport"("fingerprint");

-- CreateIndex
CREATE INDEX "BugReport_userId_idx" ON "BugReport"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "BugReportKey_tokenHash_key" ON "BugReportKey"("tokenHash");


-- Same as every other table: only the owner role (the app) can read it. No FORCE.
ALTER TABLE "BugReport" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BugReportKey" ENABLE ROW LEVEL SECURITY;
