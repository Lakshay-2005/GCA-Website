import { prisma } from "../db/prisma";
import type { Prisma } from "@prisma/client";

/** Appends an auditable entry to an alert's timeline. Timeline rows are never edited or deleted. */
export async function addTimelineEvent(
  alertId: string,
  eventType: string,
  message: string,
  opts: { actorUserId?: string | null; metadata?: Prisma.InputJsonValue; at?: Date } = {},
) {
  return prisma.alertTimelineEvent.create({
    data: {
      alertId,
      eventType,
      message,
      actorUserId: opts.actorUserId ?? undefined,
      metadata: opts.metadata,
      ...(opts.at ? { createdAt: opts.at } : {}),
    },
  });
}
