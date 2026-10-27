/* eslint-disable no-console */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

const DEMO_PASSWORD = "Password123!";

async function main() {
  console.log("Seeding GCA demo data...");
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);

  // ── Users ────────────────────────────────────────────────────────────
  const admin = await prisma.user.upsert({
    where: { email: "admin@gca.dev" },
    update: {},
    create: { name: "Platform Admin", email: "admin@gca.dev", passwordHash, role: "ADMIN" },
  });

  const caregiver = await prisma.user.upsert({
    where: { email: "caregiver@gca.dev" },
    update: {},
    create: { name: "Priya Sharma", email: "caregiver@gca.dev", passwordHash, role: "CAREGIVER", phone: "+91-9800000001" },
  });

  const elderUser = await prisma.user.upsert({
    where: { email: "elder@gca.dev" },
    update: {},
    create: {
      name: "Ram Mittal",
      email: "elder@gca.dev",
      passwordHash,
      role: "ELDER",
      phone: "+91-9800000002",
      preferredLanguage: "HI",
    },
  });

  const trustedContact = await prisma.user.upsert({
    where: { email: "contact@gca.dev" },
    update: {},
    create: { name: "Anika Mittal", email: "contact@gca.dev", passwordHash, role: "TRUSTED_CONTACT", phone: "+91-9800000003" },
  });

  // ── Elder profile ────────────────────────────────────────────────────
  const elder = await prisma.elder.upsert({
    where: { userId: elderUser.id },
    update: {},
    create: {
      userId: elderUser.id,
      dateOfBirth: new Date("1950-04-12"),
      gender: "MALE",
      address: "12 MG Road, Chandigarh",
      medicalHistory: "Hypertension, managed with medication.",
      interfaceMode: "SIMPLE",
    },
  });

  // ── Relationships ────────────────────────────────────────────────────
  await prisma.caregiverRelationship.upsert({
    where: { caregiverId_elderId: { caregiverId: caregiver.id, elderId: elder.id } },
    update: {},
    create: { caregiverId: caregiver.id, elderId: elder.id, isPrimary: true, status: "ACTIVE" },
  });

  await prisma.trustedContactRelationship.upsert({
    where: { elderId_contactUserId: { elderId: elder.id, contactUserId: trustedContact.id } },
    update: {},
    create: {
      elderId: elder.id,
      contactUserId: trustedContact.id,
      relationshipLabel: "Daughter",
      isPrimaryEmergencyContact: true,
      status: "ACTIVE",
    },
  });

  // ── Consent (Level 3 clinical info) ──────────────────────────────────
  const consentCategories: { category: "WEEKLY_REPORT" | "MEDICATION" | "DAILY_WELLNESS" | "HEART_RATE" | "MEDICAL_HISTORY" | "CLINICAL_REPORTS"; isGranted: boolean }[] = [
    { category: "WEEKLY_REPORT", isGranted: true },
    { category: "MEDICATION", isGranted: true },
    { category: "DAILY_WELLNESS", isGranted: true },
    { category: "HEART_RATE", isGranted: false },
    { category: "MEDICAL_HISTORY", isGranted: false },
    { category: "CLINICAL_REPORTS", isGranted: false },
  ];

  for (const c of consentCategories) {
    await prisma.consent.upsert({
      where: { elderId_granteeUserId_category: { elderId: elder.id, granteeUserId: trustedContact.id, category: c.category } },
      update: {},
      create: { elderId: elder.id, granteeUserId: trustedContact.id, category: c.category, isGranted: c.isGranted, updatedByUserId: elderUser.id },
    });
  }

  // ── Device + ThingSpeak telemetry source ────────────────────────────
  const device = await prisma.device.upsert({
    where: { deviceIdentifier: "GCA-DEV-0001" },
    update: {},
    create: {
      deviceIdentifier: "GCA-DEV-0001",
      status: "ACTIVE",
      elderId: elder.id,
      registeredByUserId: caregiver.id,
      firmwareVersion: "prototype-0.1",
      lastTelemetryAt: new Date(),
      lastWifiRssi: -58,
      lastHeartRate: 82,
      lastSpo2: 96,
      lastFallStatus: false,
    },
  });

  await prisma.telemetrySource.upsert({
    where: { deviceId: device.id },
    update: {},
    create: { deviceId: device.id, type: "THINGSPEAK", channelId: "demo-channel-id" },
  });

  // ── Telemetry history (last ~10 readings, ~20s apart) ───────────────
  const now = Date.now();
  const readings = Array.from({ length: 10 }).map((_, i) => ({
    deviceId: device.id,
    elderId: elder.id,
    heartRate: 78 + Math.round(Math.sin(i) * 6),
    spo2: 95 + Math.round(Math.cos(i) * 2),
    fallStatus: false,
    wifiRssi: -55 - i,
    recordedAt: new Date(now - (10 - i) * 20000),
  }));
  await prisma.telemetryReading.createMany({ data: readings });

  // ── Medication ───────────────────────────────────────────────────────
  const medication = await prisma.medication.upsert({
    where: { id: "seed-medication-0001" },
    update: {},
    create: {
      id: "seed-medication-0001",
      elderId: elder.id,
      name: "Amlodipine",
      dosage: "5mg",
      instructions: "Take with water after breakfast.",
      scheduleTimes: ["08:00", "20:00"],
      isActive: true,
      createdByUserId: caregiver.id,
    },
  });

  await prisma.medicationDose.createMany({
    data: [
      { medicationId: medication.id, scheduledFor: new Date(new Date().setHours(8, 0, 0, 0)), status: "TAKEN", confirmedAt: new Date(), confirmedByUserId: elderUser.id },
      { medicationId: medication.id, scheduledFor: new Date(new Date().setHours(20, 0, 0, 0)), status: "UPCOMING" },
    ],
  });

  // ── Resolved historical alert (for demo/report data) ────────────────
  const pastAlert = await prisma.alert.create({
    data: {
      elderId: elder.id,
      deviceId: device.id,
      type: "DEVICE_OFFLINE",
      severity: "WARNING",
      status: "RESOLVED",
      detectedAt: new Date(now - 1000 * 60 * 60 * 24),
      acknowledgedAt: new Date(now - 1000 * 60 * 60 * 23),
      acknowledgedByUserId: caregiver.id,
      resolvedAt: new Date(now - 1000 * 60 * 60 * 22),
      resolvedByUserId: caregiver.id,
      resolutionNote: "Wi-Fi reconnected automatically.",
    },
  });

  await prisma.alertTimelineEvent.createMany({
    data: [
      { alertId: pastAlert.id, eventType: "DETECTED", message: "Device stopped sending telemetry.", createdAt: new Date(now - 1000 * 60 * 60 * 24) },
      { alertId: pastAlert.id, eventType: "ACKNOWLEDGED", message: "Caregiver acknowledged the alert.", actorUserId: caregiver.id, createdAt: new Date(now - 1000 * 60 * 60 * 23) },
      { alertId: pastAlert.id, eventType: "RESOLVED", message: "Alert resolved: Wi-Fi reconnected automatically.", actorUserId: caregiver.id, createdAt: new Date(now - 1000 * 60 * 60 * 22) },
    ],
  });

  console.log("Seed complete.");
  console.log("Demo accounts (all use password: %s)", DEMO_PASSWORD);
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
