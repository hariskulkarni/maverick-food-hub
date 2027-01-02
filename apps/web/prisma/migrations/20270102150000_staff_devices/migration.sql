-- Phones with the Flavrly Admin app that take pushes. New table only.
-- CreateTable
CREATE TABLE "StaffDevice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "platform" TEXT NOT NULL DEFAULT 'android',
    "appVersion" TEXT,
    "lang" TEXT NOT NULL DEFAULT 'en',
    "sound" TEXT NOT NULL DEFAULT 'alarm',
    "off" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "ticketId" TEXT,
    "ticketAt" TIMESTAMP(3),
    "watchedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffDevice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StaffDevice_token_key" ON "StaffDevice"("token");

-- CreateIndex
CREATE INDEX "StaffDevice_userId_idx" ON "StaffDevice"("userId");

-- CreateIndex
CREATE INDEX "StaffDevice_sessionId_idx" ON "StaffDevice"("sessionId");

-- AddForeignKey
ALTER TABLE "StaffDevice" ADD CONSTRAINT "StaffDevice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffDevice" ADD CONSTRAINT "StaffDevice_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "UserSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Same as every other table: only the owner role (the app) can read it. No FORCE.
ALTER TABLE "StaffDevice" ENABLE ROW LEVEL SECURITY;
