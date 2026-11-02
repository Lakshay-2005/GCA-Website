-- Per-elder emergency settings (escalation timing, SMS text, wearable fallback number/message).
ALTER TABLE "elders" ADD COLUMN "caregiverAckTimeoutSec" INTEGER,
ADD COLUMN "trustedContactTimeoutSec" INTEGER,
ADD COLUMN "caregiverSmsTemplate" TEXT,
ADD COLUMN "trustedContactSmsTemplate" TEXT,
ADD COLUMN "deviceFallbackSmsNumber" TEXT,
ADD COLUMN "deviceFallbackSmsMessage" TEXT,
ADD COLUMN "deviceConfigVersion" INTEGER NOT NULL DEFAULT 1;
