-- AlterTable
ALTER TABLE "ml_assessments" ADD COLUMN     "outputDrift" JSONB;

-- CreateTable
CREATE TABLE "device_daily_summaries" (
    "id" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "elderId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "minutesWithData" INTEGER NOT NULL,
    "coverage" DOUBLE PRECISION NOT NULL,
    "qualityP10" DOUBLE PRECISION,
    "qualityP50" DOUBLE PRECISION,
    "qualityP90" DOUBLE PRECISION,
    "offWristShare" DOUBLE PRECISION,
    "windows" INTEGER NOT NULL,
    "qualityRejectedShare" DOUBLE PRECISION,
    "usableStillWindows" INTEGER NOT NULL,
    "sensorNotices" INTEGER NOT NULL DEFAULT 0,
    "personalFlags" INTEGER NOT NULL DEFAULT 0,
    "safetyFindings" INTEGER NOT NULL DEFAULT 0,
    "computedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "device_daily_summaries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ml_drift_reports" (
    "id" TEXT NOT NULL,
    "weekStart" TEXT NOT NULL,
    "computedAt" TIMESTAMP(3) NOT NULL,
    "elders" INTEGER NOT NULL,
    "personDays" DOUBLE PRECISION NOT NULL,
    "inputPsi" JSONB NOT NULL,
    "outputPsi" JSONB NOT NULL,
    "flagsPerPersonDay" JSONB NOT NULL,
    "labelledEvents" INTEGER NOT NULL DEFAULT 0,
    "missedEvents" INTEGER,
    "falseAlertsPerPersonDay" DOUBLE PRECISION,
    "triggers" JSONB NOT NULL,

    CONSTRAINT "ml_drift_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ml_event_labels" (
    "id" TEXT NOT NULL,
    "elderId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "start" TIMESTAMP(3) NOT NULL,
    "end" TIMESTAMP(3) NOT NULL,
    "source" TEXT NOT NULL,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ml_event_labels_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "device_daily_summaries_elderId_day_idx" ON "device_daily_summaries"("elderId", "day");

-- CreateIndex
CREATE UNIQUE INDEX "device_daily_summaries_deviceId_day_key" ON "device_daily_summaries"("deviceId", "day");

-- CreateIndex
CREATE UNIQUE INDEX "ml_drift_reports_weekStart_key" ON "ml_drift_reports"("weekStart");

-- CreateIndex
CREATE INDEX "ml_event_labels_elderId_start_idx" ON "ml_event_labels"("elderId", "start");

-- AddForeignKey
ALTER TABLE "device_daily_summaries" ADD CONSTRAINT "device_daily_summaries_elderId_fkey" FOREIGN KEY ("elderId") REFERENCES "elders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ml_event_labels" ADD CONSTRAINT "ml_event_labels_elderId_fkey" FOREIGN KEY ("elderId") REFERENCES "elders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

