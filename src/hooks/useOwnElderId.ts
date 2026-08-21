"use client";

import { useFetch } from "./useFetch";
import { ElderApi } from "@/lib/api/endpoints";
import type { ElderSummary } from "@/types/api";

/** Resolves the authenticated Elder's own Elder record id (their profile, not their user id). */
export function useOwnElderId() {
  const { data, isLoading, error, reload } = useFetch<ElderSummary[]>(() => ElderApi.list(), []);
  return { elderId: data?.[0]?.id ?? null, elder: data?.[0] ?? null, isLoading, error, reload };
}
