import type { Response } from "express";

/** Standard success envelope (docs/09 §20). */
export function sendSuccess<T>(res: Response, data: T, statusCode = 200): Response {
  return res.status(statusCode).json({ success: true, data });
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export function sendPaginated<T>(res: Response, items: T[], meta: PaginationMeta): Response {
  return res.status(200).json({ success: true, data: items, meta });
}
