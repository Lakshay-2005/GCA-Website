-- AlterTable
ALTER TABLE "telemetry_readings" ADD COLUMN     "accelDynG" DOUBLE PRECISION,
ADD COLUMN     "offWrist" BOOLEAN,
ADD COLUMN     "signalQuality" INTEGER;

-- CreateTable
CREATE TABLE "ml_assessments" (
    "elderId" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "computedAt" TIMESTAMP(3) NOT NULL,
    "daysOfData" INTEGER,
    "result" JSONB,
    "error" TEXT,

    CONSTRAINT "ml_assessments_pkey" PRIMARY KEY ("elderId")
);

-- CreateTable
CREATE TABLE "ml_detections" (
    "id" TEXT NOT NULL,
    "elderId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "tier" TEXT NOT NULL,
    "rule" TEXT NOT NULL,
    "firedAt" TIMESTAMP(3) NOT NULL,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ml_detections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ml_detections_elderId_firedAt_idx" ON "ml_detections"("elderId", "firedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ml_detections_elderId_kind_channel_rule_firedAt_key" ON "ml_detections"("elderId", "kind", "channel", "rule", "firedAt");

-- AddForeignKey
ALTER TABLE "ml_assessments" ADD CONSTRAINT "ml_assessments_elderId_fkey" FOREIGN KEY ("elderId") REFERENCES "elders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ml_detections" ADD CONSTRAINT "ml_detections_elderId_fkey" FOREIGN KEY ("elderId") REFERENCES "elders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

