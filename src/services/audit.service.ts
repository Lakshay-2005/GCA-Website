import { prisma } from "../db/prisma";
import type { AuditResult } from "@prisma/client";
import { logger } from "../utils/logger";

interface RecordAuditInput {
  actorUserId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  result?: AuditResult;
  metadata?: Record<string, unknown>;
}

/**
 * Centralized, immutable audit logging (docs/04 §8, docs/17 §31-33).
 * Audit logs are for accountability/security, never for debugging — they must
 * not be deleted by ordinary users and must avoid unnecessary sensitive data.
 */
export const AuditService = {
  async record(input: RecordAuditInput): Promise<void> {
    try {
      await prisma.auditLog.create({
        data: {
          actorUserId: input.actorUserId ?? null,
          action: input.action,
          resourceType: input.resourceType,
          resourceId: input.resourceId ?? null,
          result: input.result ?? "SUCCESS",
          metadata: input.metadata as never,
        },
      });
    } catch (err) {
      // Audit failures must never block the primary operation, but must be visible operationally.
      logger.error({ err, input }, "Failed to record audit log");
    }
  },

  async list(params: { page: number; limit: number; actorUserId?: string; resourceType?: string }) {
    const where = {
      ...(params.actorUserId ? { actorUserId: params.actorUserId } : {}),
      ...(params.resourceType ? { resourceType: params.resourceType } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
        include: { actor: { select: { id: true, name: true, email: true, role: true } } },
      }),
      prisma.auditLog.count({ where }),
    ]);

    return { items, total };
  },
};
