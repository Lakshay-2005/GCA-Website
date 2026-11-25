-- CreateTable
CREATE TABLE "sage_preferences" (
    "elderId" TEXT NOT NULL,
    "language" "VoiceLanguage" NOT NULL DEFAULT 'EN',
    "mode" TEXT NOT NULL DEFAULT 'ON_DEMAND',
    "speechRate" DOUBLE PRECISION NOT NULL DEFAULT 0.9,
    "checkInTimes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "quietStart" TEXT NOT NULL DEFAULT '22:00',
    "quietEnd" TEXT NOT NULL DEFAULT '07:00',
    "memoryEnabled" BOOLEAN NOT NULL DEFAULT false,
    "memories" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sage_preferences_pkey" PRIMARY KEY ("elderId")
);

-- CreateTable
CREATE TABLE "sage_sessions" (
    "id" TEXT NOT NULL,
    "elderId" TEXT NOT NULL,
    "history" JSONB NOT NULL DEFAULT '[]',
    "pendingAction" JSONB,
    "busyUntil" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sage_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sage_turns" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PROCESSING',
    "result" JSONB,
    "audioRequests" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sage_turns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sage_routines" (
    "id" TEXT NOT NULL,
    "elderId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "time" TEXT NOT NULL,
    "daysOfWeek" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "timezone" TEXT NOT NULL,
    "nextDueAt" TIMESTAMP(3) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sage_routines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sage_usage" (
    "id" TEXT NOT NULL,
    "elderId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "turnCount" INTEGER NOT NULL DEFAULT 0,
    "sttSeconds" INTEGER NOT NULL DEFAULT 0,
    "ttsCharacters" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "sage_usage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sage_sessions_elderId_expiresAt_idx" ON "sage_sessions"("elderId", "expiresAt");

-- CreateIndex
CREATE INDEX "sage_sessions_expiresAt_idx" ON "sage_sessions"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "sage_turns_sessionId_requestId_key" ON "sage_turns"("sessionId", "requestId");

-- CreateIndex
CREATE INDEX "sage_routines_enabled_nextDueAt_idx" ON "sage_routines"("enabled", "nextDueAt");

-- CreateIndex
CREATE INDEX "sage_routines_elderId_idx" ON "sage_routines"("elderId");

-- AddForeignKey
ALTER TABLE "sage_preferences" ADD CONSTRAINT "sage_preferences_elderId_fkey" FOREIGN KEY ("elderId") REFERENCES "elders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sage_sessions" ADD CONSTRAINT "sage_sessions_elderId_fkey" FOREIGN KEY ("elderId") REFERENCES "elders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sage_turns" ADD CONSTRAINT "sage_turns_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "sage_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sage_routines" ADD CONSTRAINT "sage_routines_elderId_fkey" FOREIGN KEY ("elderId") REFERENCES "elders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sage_usage" ADD CONSTRAINT "sage_usage_elderId_fkey" FOREIGN KEY ("elderId") REFERENCES "elders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
