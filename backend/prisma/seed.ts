/* eslint-disable no-console */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

/**
 * DEMO / LOCAL-DEVELOPMENT SEED — never run against a production database.
 *
 * Creates one linked household (admin, caregiver, elder, trusted contact) and an
 * unconnected demo wearable. Idempotent: re-running updates nothing that already
 * exists and never duplicates rows. It does not fabricate live telemetry: the
 * demo device has no readings and a placeholder (non-numeric) channel ID, so it
 * shows as "no data" until you either use TELEMETRY_MODE=mock (clearly labelled
 * simulated data) or assign a real ThingSpeak channel (docs/THINGSPEAK_SETUP.md).
 */
const prisma = new PrismaClient();

const DEMO_PASSWORD = process.env.DEMO_SEED_PASSWORD ?? "Password123!";
const DEMO_MEDICATION_ID = "5b0c6f3e-6a4f-4f3e-9a51-6d1c0e2a0001";
export const DEMO_CHANNEL_PLACEHOLDER = "DEMO-NOT-A-REAL-CHANNEL";

async function main() {
  const allowProd = ["1", "true", "yes"].includes(String(process.env.ALLOW_DEMO_SEED ?? "").toLowerCase());
  if (process.env.NODE_ENV === "production" && !allowProd) {
    throw new Error("Refusing to seed demo accounts with NODE_ENV=production. This seed is for local development and demos only.");
  }

  console.log("Seeding GCA demo household (development only)...");
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);

  const admin = await prisma.user.upsert({
    where: { email: "admin@gca.dev" },
    update: {},
    create: { name: "Platform Admin (demo)", email: "admin@gca.dev", passwordHash, role: "ADMIN" },
  });

  const caregiver = await prisma.user.upsert({
    where: { email: "caregiver@gca.dev" },
    update: {},
    create: { name: "Priya Sharma", email: "caregiver@gca.dev", passwordHash, role: "CAREGIVER", phone: "+919800000001" },
  });

  const elderUser = await prisma.user.upsert({
    where: { email: "elder@gca.dev" },
    update: {},
    create: { name: "Ram Mittal", email: "elder@gca.dev", passwordHash, role: "ELDER", phone: "+919800000002", preferredLanguage: "HI" },
  });

  const trustedContact = await prisma.user.upsert({
    where: { email: "contact@gca.dev" },
    update: {},
    create: { name: "Anika Mittal", email: "contact@gca.dev", passwordHash, role: "TRUSTED_CONTACT", phone: "+919800000003" },
  });

  const elder = await prisma.elder.upsert({
    where: { userId: elderUser.id },
    update: {},
    create: {
      userId: elderUser.id,
      dateOfBirth: new Date("1950-04-12"),
      gender: "MALE",
      address: "12 MG Road, Chandigarh",
      medicalHistory: "Hypertension, managed with medication. (Demo data.)",
      interfaceMode: "SIMPLE",
      timezone: "Asia/Kolkata",
    },
  });

  await prisma.caregiverRelationship.upsert({
    where: { caregiverId_elderId: { caregiverId: caregiver.id, elderId: elder.id } },
    update: {},
    create: { caregiverId: caregiver.id, elderId: elder.id, isPrimary: true, status: "ACTIVE" },
  });

  await prisma.trustedContactRelationship.upsert({
    where: { elderId_contactUserId: { elderId: elder.id, contactUserId: trustedContact.id } },
    update: {},
    create: { elderId: elder.id, contactUserId: trustedContact.id, relationshipLabel: "Daughter", isPrimaryEmergencyContact: true, status: "ACTIVE" },
  });

  // Consent: medication shared, vitals withheld — demonstrates that the trusted
  // contact sees emergencies but not heart-rate data until the elder grants it.
  const consents = [
    { category: "WEEKLY_REPORT", isGranted: true },
    { category: "MEDICATION", isGranted: true },
    { category: "DAILY_WELLNESS", isGranted: true },
    { category: "HEART_RATE", isGranted: false },
    { category: "MEDICAL_HISTORY", isGranted: false },
    { category: "CLINICAL_REPORTS", isGranted: false },
  ] as const;
  for (const c of consents) {
    await prisma.consent.upsert({
      where: { elderId_granteeUserId_category: { elderId: elder.id, granteeUserId: trustedContact.id, category: c.category } },
      update: {},
      create: { elderId: elder.id, granteeUserId: trustedContact.id, category: c.category, isGranted: c.isGranted, updatedByUserId: elderUser.id },
    });
  }

  // Demo wearable: registered and assigned, but with NO telemetry and a placeholder channel.
  const device = await prisma.device.upsert({
    where: { deviceIdentifier: "GCA-DEMO-0001" },
    update: {},
    create: { deviceIdentifier: "GCA-DEMO-0001", status: "REGISTERED", elderId: elder.id, registeredByUserId: caregiver.id, firmwareVersion: "gca-fw-0.2.0" },
  });
  await prisma.telemetrySource.upsert({
    where: { deviceId: device.id },
    update: {},
    create: { deviceId: device.id, type: "THINGSPEAK", channelId: DEMO_CHANNEL_PLACEHOLDER },
  });

  await prisma.medication.upsert({
    where: { id: DEMO_MEDICATION_ID },
    update: {},
    create: {
      id: DEMO_MEDICATION_ID,
      elderId: elder.id,
      name: "Amlodipine",
      dosage: "5mg",
      instructions: "Take with water after breakfast.",
      scheduleTimes: ["08:00", "20:00"],
      isActive: true,
      createdByUserId: caregiver.id,
    },
  });
  // Dose rows are materialized by the backend in the elder's timezone; the seed does not invent history.

  console.log("Seed complete. DEMO accounts (password from DEMO_SEED_PASSWORD or the documented default):");
  console.table([
    { role: "ADMIN", email: admin.email },
    { role: "CAREGIVER", email: caregiver.email },
    { role: "ELDER", email: elderUser.email },
    { role: "TRUSTED_CONTACT", email: trustedContact.email },
  ]);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
