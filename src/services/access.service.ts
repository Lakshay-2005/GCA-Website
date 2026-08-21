import { prisma } from "../db/prisma";
import { AppError } from "../errors/AppError";
import type { AuthContext } from "../types/domain";
import type { ConsentCategory } from "@prisma/client";

export type ElderRelation = "SELF" | "CAREGIVER" | "TRUSTED_CONTACT" | "NONE";

export interface ElderAccess {
  relation: ElderRelation;
  elderId: string;
  isPrimaryCaregiver: boolean;
  isPrimaryEmergencyContact: boolean;
}

/**
 * Resource-level authorization (docs/08 §10, docs/17 §6).
 * Role-based access alone is not sufficient — a Caregiver may manage elders in
 * general, but that never implies access to every elder on the platform.
 * Platform Administrators are intentionally excluded: they do not automatically
 * receive access to private elder health information (docs/04 §3, docs/17 §9).
 */
export async function resolveElderRelation(auth: AuthContext, elderId: string): Promise<ElderAccess> {
  const base = { elderId, isPrimaryCaregiver: false, isPrimaryEmergencyContact: false };

  if (auth.role === "ELDER") {
    const elder = await prisma.elder.findUnique({ where: { id: elderId }, select: { userId: true } });
    if (elder?.userId === auth.userId) {
      return { ...base, relation: "SELF" };
    }
    return { ...base, relation: "NONE" };
  }

  if (auth.role === "CAREGIVER") {
    const relationship = await prisma.caregiverRelationship.findFirst({
      where: { elderId, caregiverId: auth.userId, status: "ACTIVE" },
    });
    if (relationship) {
      return { ...base, relation: "CAREGIVER", isPrimaryCaregiver: relationship.isPrimary };
    }
    return { ...base, relation: "NONE" };
  }

  if (auth.role === "TRUSTED_CONTACT") {
    const relationship = await prisma.trustedContactRelationship.findFirst({
      where: { elderId, contactUserId: auth.userId, status: "ACTIVE" },
    });
    if (relationship) {
      return {
        ...base,
        relation: "TRUSTED_CONTACT",
        isPrimaryEmergencyContact: relationship.isPrimaryEmergencyContact,
      };
    }
    return { ...base, relation: "NONE" };
  }

  // Platform Administrator: never implicitly granted elder access.
  return { ...base, relation: "NONE" };
}

export async function assertElderAccess(
  auth: AuthContext,
  elderId: string,
  allowedRelations: ElderRelation[] = ["SELF", "CAREGIVER", "TRUSTED_CONTACT"],
): Promise<ElderAccess> {
  const access = await resolveElderRelation(auth, elderId);
  if (access.relation === "NONE" || !allowedRelations.includes(access.relation)) {
    throw AppError.forbidden("You are not authorized to access this elder's information.");
  }
  return access;
}

/**
 * Consent enforcement for Level 3 clinical information (docs/04 §4, §6).
 * Emergency information (Level 1) can never be gated by consent — callers
 * must not invoke this for emergency-category data.
 */
export async function hasConsent(elderId: string, granteeUserId: string, category: ConsentCategory): Promise<boolean> {
  const consent = await prisma.consent.findUnique({
    where: { elderId_granteeUserId_category: { elderId, granteeUserId, category } },
  });
  return consent?.isGranted ?? false;
}

export async function assertConsent(elderId: string, granteeUserId: string, category: ConsentCategory): Promise<void> {
  const granted = await hasConsent(elderId, granteeUserId, category);
  if (!granted) {
    throw AppError.forbidden("Access to this information has not been granted by the elder.");
  }
}
