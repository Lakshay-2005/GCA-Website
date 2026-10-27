import { randomUUID } from "crypto";
import { prisma } from "../../src/db/prisma";
import { signAccessToken } from "../../src/utils/jwt";
import type { UserRole } from "@prisma/client";

/** Creates users directly (fast; no bcrypt round-trips) and returns signed access tokens. */
export async function makeUser(role: UserRole, label: string, phone: string | null = "+919800000000") {
  const id = randomUUID();
  const user = await prisma.user.create({
    data: { id, role, name: `${label} ${id.slice(0, 6)}`, email: `${label}-${id}@test.gca.invalid`, passwordHash: "x", phone },
  });
  return { user, token: signAccessToken(user) };
}

/** One linked household: elder + primary caregiver + trusted contact (+ optional device). */
export async function makeHousehold(opts: { vitalsConsent?: boolean; withDevice?: boolean } = {}) {
  const elderAcc = await makeUser("ELDER", "elder");
  const caregiver = await makeUser("CAREGIVER", "cg");
  const contact = await makeUser("TRUSTED_CONTACT", "tc");
  const elder = await prisma.elder.create({ data: { userId: elderAcc.user.id, timezone: "Asia/Kolkata" } });
  await prisma.caregiverRelationship.create({ data: { caregiverId: caregiver.user.id, elderId: elder.id, isPrimary: true } });
  await prisma.trustedContactRelationship.create({
    data: { elderId: elder.id, contactUserId: contact.user.id, relationshipLabel: "Daughter", isPrimaryEmergencyContact: true },
  });
  await prisma.consent.create({
    data: { elderId: elder.id, granteeUserId: contact.user.id, category: "HEART_RATE", isGranted: Boolean(opts.vitalsConsent), updatedByUserId: elderAcc.user.id },
  });
  let device: { id: string; elderId: string } | null = null;
  if (opts.withDevice) {
    const d = await prisma.device.create({
      data: { deviceIdentifier: `dev-${randomUUID()}`, elderId: elder.id, registeredByUserId: caregiver.user.id, status: "REGISTERED" },
    });
    device = { id: d.id, elderId: elder.id };
  }
  return { elder, elderAcc, caregiver, contact, device };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
