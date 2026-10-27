/* eslint-disable no-console */
import path from "path";
import fs from "fs";
import dotenv from "dotenv";
import { PrismaClient, type UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";

/**
 * DEMO / LOCAL-DEVELOPMENT SEED — never run against a production database.
 *
 * Creates (or updates in place) one linked demo household:
 *   Devendra Mehta (elder) ← Kavita Rao (caregiver), Aarav Mehta (trusted contact);
 *   Lakshay Mittal administers the platform (no clinical access).
 *
 * Passwords are NOT in source. They are read from environment variables
 * DEMO_PASSWORD_{ADMIN,CAREGIVER,ELDER,TRUSTED_CONTACT}, or from the git-ignored
 * file local-only/demo-seed.env (see docs/DEMO_ACCOUNTS.md). The seed refuses to
 * run without them.
 *
 * Idempotent: re-running updates the same rows. Accounts from the previous demo
 * household are renamed in place (relationships, alerts and history preserved)
 * and their old login IDs stop existing.
 */
const localEnv = path.resolve(__dirname, "../../local-only/demo-seed.env");
if (fs.existsSync(localEnv)) dotenv.config({ path: localEnv, override: false });

const prisma = new PrismaClient();

interface DemoAccount {
  role: UserRole;
  name: string;
  email: string;
  phone: string | null;
  /** Previous demo login IDs that are migrated to this account. */
  legacyEmails: string[];
}

const ACCOUNTS: Record<"ADMIN" | "CAREGIVER" | "ELDER" | "TRUSTED_CONTACT", DemoAccount> = {
  ADMIN: { role: "ADMIN", name: "Lakshay Mittal", email: "lakshay@gca.test", phone: null, legacyEmails: ["admin@gca.dev"] },
  CAREGIVER: { role: "CAREGIVER", name: "Kavita Rao", email: "kavita@gca.test", phone: "+919800000001", legacyEmails: ["caregiver@gca.dev"] },
  ELDER: { role: "ELDER", name: "Devendra Mehta", email: "devendra@gca.test", phone: "+919800000002", legacyEmails: ["elder@gca.dev"] },
  TRUSTED_CONTACT: { role: "TRUSTED_CONTACT", name: "Aarav Mehta", email: "aarav@gca.test", phone: "+919800000003", legacyEmails: ["contact@gca.dev"] },
};

const DEMO_MEDICATION_ID = "5b0c6f3e-6a4f-4f3e-9a51-6d1c0e2a0001";
const DEMO_DEVICE_ID = "GCA-DEMO-0001";
const LEGACY_DEVICE_IDS = ["GCA-DEV-0001"];
/** Channel values the seed itself ever wrote. Anything else was configured by a person and is kept. */
const SEED_CHANNEL_VALUES = ["DEMO-NOT-A-REAL-CHANNEL", "demo-channel-id"];
export const DEMO_CHANNEL_PLACEHOLDER = "DEMO-NOT-A-REAL-CHANNEL";

function passwordFor(key: keyof typeof ACCOUNTS): string {
  const value = process.env[`DEMO_PASSWORD_${key}`];
  if (!value || value.length < 12) {
    throw new Error(
      `DEMO_PASSWORD_${key} is missing or shorter than 12 characters. Create local-only/demo-seed.env (docs/DEMO_ACCOUNTS.md) or set the variable.`,
    );
  }
  return value;
}

/** Finds the current or legacy row for an account and brings it to the desired identity. */
async function upsertAccount(key: keyof typeof ACCOUNTS) {
  const a = ACCOUNTS[key];
  const passwordHash = await bcrypt.hash(passwordFor(key), 12);
  const current = await prisma.user.findUnique({ where: { email: a.email } });
  const legacy = current ? null : await prisma.user.findFirst({ where: { email: { in: a.legacyEmails } } });
  const existing = current ?? legacy;

  if (existing && existing.role !== a.role) {
    throw new Error(`Existing account for ${a.email} has role ${existing.role}, expected ${a.role}. Not modifying it.`);
  }

  const data = { name: a.name, email: a.email, phone: a.phone, passwordHash, status: "ACTIVE" as const, deletedAt: null };
  const user = existing
    ? await prisma.user.update({ where: { id: existing.id }, data })
    : await prisma.user.create({ data: { ...data, role: a.role, ...(a.role === "ELDER" ? { preferredLanguage: "HI" as const } : {}) } });

  // Any session issued under the previous identity/password ends now.
  await prisma.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
  if (legacy) console.log(`  migrated legacy demo account -> ${a.email}`);
  return user;
}

async function main() {
  const allowProd = ["1", "true", "yes"].includes(String(process.env.ALLOW_DEMO_SEED ?? "").toLowerCase());
  if (process.env.NODE_ENV === "production" && !allowProd) {
    throw new Error("Refusing to seed demo accounts with NODE_ENV=production. This seed is for local development and demos only.");
  }

  console.log("Seeding GCA demo household (development only)...");
  const admin = await upsertAccount("ADMIN");
  const caregiver = await upsertAccount("CAREGIVER");
  const elderUser = await upsertAccount("ELDER");
  const contact = await upsertAccount("TRUSTED_CONTACT");

  const elder = await prisma.elder.upsert({
    where: { userId: elderUser.id },
    // Profile fields are only set on creation; a reseed never overwrites edits made in the app.
    update: {},
    create: {
      userId: elderUser.id,
      dateOfBirth: new Date("1951-03-08"),
      gender: "MALE",
      address: "14 Sector 21, Chandigarh (demo)",
      medicalHistory: "Hypertension, managed with medication. (Demo data.)",
      interfaceMode: "SIMPLE",
      timezone: "Asia/Kolkata",
    },
  });

  await prisma.caregiverRelationship.upsert({
    where: { caregiverId_elderId: { caregiverId: caregiver.id, elderId: elder.id } },
    update: { status: "ACTIVE", isPrimary: true },
    create: { caregiverId: caregiver.id, elderId: elder.id, isPrimary: true, status: "ACTIVE" },
  });

  await prisma.trustedContactRelationship.upsert({
    where: { elderId_contactUserId: { elderId: elder.id, contactUserId: contact.id } },
    update: { status: "ACTIVE" },
    create: { elderId: elder.id, contactUserId: contact.id, relationshipLabel: "Son", isPrimaryEmergencyContact: true, status: "ACTIVE" },
  });

  // Medication shared, vitals withheld: shows the trusted contact sees emergencies but not heart-rate data.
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
      where: { elderId_granteeUserId_category: { elderId: elder.id, granteeUserId: contact.id, category: c.category } },
      update: {},
      create: { elderId: elder.id, granteeUserId: contact.id, category: c.category, isGranted: c.isGranted, updatedByUserId: elderUser.id },
    });
  }

  // Demo wearable: assigned to Devendra, placeholder channel, no fabricated readings.
  let device = await prisma.device.findUnique({ where: { deviceIdentifier: DEMO_DEVICE_ID } });
  if (!device) {
    const legacy = await prisma.device.findFirst({ where: { deviceIdentifier: { in: LEGACY_DEVICE_IDS } } });
    device = legacy
      ? await prisma.device.update({ where: { id: legacy.id }, data: { deviceIdentifier: DEMO_DEVICE_ID } })
      : await prisma.device.create({
          data: { deviceIdentifier: DEMO_DEVICE_ID, status: "REGISTERED", elderId: elder.id, registeredByUserId: caregiver.id, firmwareVersion: "gca-fw-0.2.0" },
        });
  }
  if (device.elderId !== elder.id) device = await prisma.device.update({ where: { id: device.id }, data: { elderId: elder.id } });
  // Only replace a channel the seed itself created; a real channel assigned later is preserved.
  const source = await prisma.telemetrySource.findUnique({ where: { deviceId: device.id } });
  if (!source) {
    await prisma.telemetrySource.create({ data: { deviceId: device.id, type: "THINGSPEAK", channelId: DEMO_CHANNEL_PLACEHOLDER } });
  } else if (SEED_CHANNEL_VALUES.includes(source.channelId) && source.channelId !== DEMO_CHANNEL_PLACEHOLDER) {
    await prisma.telemetrySource.update({ where: { id: source.id }, data: { channelId: DEMO_CHANNEL_PLACEHOLDER, readApiKey: null, lastEntryId: null } });
  }

  // Earlier demo seeds wrote invented readings without a ThingSpeak entry id. Real readings always
  // carry one, so any reading without it is labelled simulated rather than shown as real data.
  const relabelled = await prisma.telemetryReading.updateMany({
    where: { elderId: elder.id, sourceEntryId: null, simulated: false },
    data: { simulated: true },
  });
  const currentSource = await prisma.telemetrySource.findUnique({ where: { deviceId: device.id } });
  if (currentSource && SEED_CHANNEL_VALUES.includes(currentSource.channelId) && device.lastTelemetryAt && !device.lastTelemetrySimulated) {
    await prisma.device.update({ where: { id: device.id }, data: { lastTelemetrySimulated: true } });
  }
  if (relabelled.count) console.log(`  labelled ${relabelled.count} legacy demo reading(s) as simulated`);

  // Test runs leave fall/SOS alerts open on the demo household, which buries any live alert.
  // Close only this household's open alerts older than a day, with a note saying why.
  const staleBefore = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const stale = await prisma.alert.findMany({
    where: { elderId: elder.id, detectedAt: { lt: staleBefore }, status: { notIn: ["RESOLVED", "CANCELLED", "FALSE_POSITIVE"] } },
    select: { id: true },
  });
  if (stale.length) {
    const ids = stale.map((a) => a.id);
    await prisma.alert.updateMany({
      where: { id: { in: ids } },
      data: { status: "RESOLVED", resolvedAt: new Date(), resolutionNote: "Closed by the demo seed: stale test alert (older than 24 hours)." },
    });
    await prisma.alertTimelineEvent.createMany({
      data: ids.map((alertId) => ({ alertId, eventType: "RESOLVED", message: "Closed by the demo seed: stale test alert (older than 24 hours)." })),
    });
    console.log(`  closed ${stale.length} stale demo alert(s)`);
  }

  await prisma.medication.upsert({
    where: { id: DEMO_MEDICATION_ID },
    update: { elderId: elder.id },
    create: {
      id: DEMO_MEDICATION_ID,
      elderId: elder.id,
      name: "Amlodipine",
      dosage: "5 mg",
      instructions: "Take with water after breakfast.",
      scheduleTimes: ["08:00", "20:00"],
      isActive: true,
      createdByUserId: caregiver.id,
    },
  });

  console.log("Seed complete. Demo login IDs (passwords: local-only/DEMO_CREDENTIALS.md):");
  console.table([
    { role: "ADMIN", email: admin.email },
    { role: "CAREGIVER", email: caregiver.email },
    { role: "ELDER", email: elderUser.email },
    { role: "TRUSTED_CONTACT", email: contact.email },
  ]);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
