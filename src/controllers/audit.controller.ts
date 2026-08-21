import { asyncHandler } from "../utils/asyncHandler";
import { AuditService } from "../services/audit.service";

export const AuditController = {
  list: asyncHandler(async (req, res) => {
    const { page = 1, limit = 25, actorUserId, resourceType } = req.query as unknown as {
      page?: number;
      limit?: number;
      actorUserId?: string;
      resourceType?: string;
    };
    const { items, total } = await AuditService.list({ page: Number(page), limit: Number(limit), actorUserId, resourceType });
    res.json({ success: true, data: items, meta: { page: Number(page), limit: Number(limit), total, totalPages: Math.ceil(total / Number(limit)) } });
  }),
};
