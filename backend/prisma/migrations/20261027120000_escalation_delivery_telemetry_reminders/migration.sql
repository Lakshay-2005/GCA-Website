-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('QUEUED', 'ATTEMPTED', 'ACCEPTED', 'DELIVERED', 'RETRYING', 'FAILED', 'UNKNOWN', 'SIMULATED', 'NOT_CONFIGURED');

-- CreateEnum
CREATE TYPE "ReminderStatus" AS ENUM ('PENDING', 'SENT', 'CANCELLED');

-- DropIndex
DROP INDEX "medication_doses_medicationId_scheduledFor_idx";

-- AlterTable
ALTER TABLE "alert_timeline_events" ADD COLUMN     "metadata" JSONB;

-- AlterTable
ALTER TABLE "alerts" ADD COLUMN     "ackDeadlineAt" TIMESTAMP(3),
ADD COLUMN     "caregiverNotifiedAt" TIMESTAMP(3),
ADD COLUMN     "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "sourceEventId" TEXT,
ADD COLUMN     "trustedContactAckDeadlineAt" TIMESTAMP(3),
ADD COLUMN     "trustedContactAcknowledgedAt" TIMESTAMP(3),
ADD COLUMN     "trustedContactAcknowledgedByUserId" TEXT,
ADD COLUMN     "trustedContactNotifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "devices" ADD COLUMN     "lastFallEventSeq" INTEGER,
ADD COLUMN     "lastTelemetrySimulated" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "elders" ADD COLUMN     "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata';

-- AlterTable
ALTER TABLE "reports" ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "telemetry_readings" ADD COLUMN     "fallEventSeq" INTEGER,
ADD COLUMN     "simulated" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sourceEntryId" INTEGER;

-- AlterTable
ALTER TABLE "telemetry_sources" ADD COLUMN     "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lastEntryId" INTEGER,
ADD COLUMN     "lastPollError" TEXT,
ADD COLUMN     "lastPollStatus" TEXT,
ADD COLUMN     "lastPolledAt" TIMESTAMP(3),
ADD COLUMN     "readApiKey" TEXT;

-- CreateTable
CREATE TABLE "notification_deliveries" (
    "id" TEXT NOT NULL,
    "notificationId" TEXT NOT NULL,
    "alertId" TEXT,
    "recipientUserId" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "provider" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "destination" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedUntil" TIMESTAMP(3),
    "providerMessageId" TEXT,
    "providerStatus" TEXT,
    "lastError" TEXT,
    "lastAttemptAt" TIMESTAMP(3),
    "acceptedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reminders" (
    "id" TEXT NOT NULL,
    "elderId" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "status" "ReminderStatus" NOT NULL DEFAULT 'PENDING',
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reminders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "notification_deliveries_idempotencyKey_key" ON "notification_deliveries"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "notification_deliveries_providerMessageId_key" ON "notification_deliveries"("providerMessageId");

-- CreateIndex
CREATE INDEX "notification_deliveries_status_nextAttemptAt_idx" ON "notification_deliveries"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "notification_deliveries_alertId_idx" ON "notification_deliveries"("alertId");

-- CreateIndex
CREATE INDEX "reminders_status_dueAt_idx" ON "reminders"("status", "dueAt");

-- CreateIndex
CREATE INDEX "reminders_elderId_dueAt_idx" ON "reminders"("elderId", "dueAt");

-- CreateIndex
CREATE INDEX "alerts_status_ackDeadlineAt_idx" ON "alerts"("status", "ackDeadlineAt");

-- CreateIndex
CREATE INDEX "alerts_status_trustedContactAckDeadlineAt_idx" ON "alerts"("status", "trustedContactAckDeadlineAt");

-- CreateIndex
CREATE INDEX "alerts_elderId_detectedAt_idx" ON "alerts"("elderId", "detectedAt");

-- CreateIndex
CREATE UNIQUE INDEX "alerts_deviceId_sourceEventId_key" ON "alerts"("deviceId", "sourceEventId");

-- Data cleanup before new unique constraints (safe on existing databases):
-- earlier versions could create duplicate dose rows (re-seeding) and duplicate
-- report rows (reports were generated on every list request).
DELETE FROM "medication_doses" d
USING "medication_doses" k
WHERE d."medicationId" = k."medicationId"
  AND d."scheduledFor" = k."scheduledFor"
  AND d."id" <> k."id"
  AND (
    (d."confirmedAt" IS NULL AND k."confirmedAt" IS NOT NULL)
    OR ((d."confirmedAt" IS NULL) = (k."confirmedAt" IS NULL) AND d."id" > k."id")
  );

DELETE FROM "reports" r
USING "reports" k
WHERE r."elderId" = k."elderId" AND r."type" = k."type"
  AND r."periodStart" = k."periodStart" AND r."periodEnd" = k."periodEnd"
  AND r."id" > k."id";

-- CreateIndex
CREATE UNIQUE INDEX "medication_doses_medicationId_scheduledFor_key" ON "medication_doses"("medicationId", "scheduledFor");

-- CreateIndex
CREATE UNIQUE INDEX "reports_elderId_type_periodStart_periodEnd_key" ON "reports"("elderId", "type", "periodStart", "periodEnd");

-- CreateIndex
CREATE UNIQUE INDEX "telemetry_readings_deviceId_sourceEntryId_key" ON "telemetry_readings"("deviceId", "sourceEntryId");

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_trustedContactAcknowledgedByUserId_fkey" FOREIGN KEY ("trustedContactAcknowledgedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_alertId_fkey" FOREIGN KEY ("alertId") REFERENCES "alerts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_elderId_fkey" FOREIGN KEY ("elderId") REFERENCES "elders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

