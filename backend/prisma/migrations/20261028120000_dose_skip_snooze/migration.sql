-- AlterEnum
ALTER TYPE "MedicationDoseStatus" ADD VALUE 'SKIPPED';

-- AlterTable
ALTER TABLE "medication_doses" ADD COLUMN     "snoozedUntil" TIMESTAMP(3);
