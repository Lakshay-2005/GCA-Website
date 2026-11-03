import { tokenStore } from "../auth/tokenStore";
import type { ApiError, PaginationMeta, PublicUser } from "@/types/api";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000/api/v1";

export class ApiClientError extends Error {
  code: string;
  status: number;
  details?: unknown;

  constructor(status: number, error: ApiError) {
    super(error.message);
    this.name = "ApiClientError";
    this.code = error.code;
    this.status = status;
    this.details = error.details;
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
  skipAuth?: boolean;
}

let refreshPromise: Promise<boolean> | null = null;
let refreshedUser: PublicUser | null = null;

/** The user returned by the most recent successful refresh (consumed once), so a reload needs no extra /auth/me call. */
export function takeRefreshedUser(): PublicUser | null {
  const u = refreshedUser;
  refreshedUser = null;
  return u;
}

/**
 * Exchanges the stored refresh token for a new pair. Concurrent callers share
 * one request. If another tab rotated the token meanwhile, our request fails
 * but storage already holds a newer token, so we retry once with it.
 */
export async function tryRefresh(): Promise<boolean> {
  const refreshToken = tokenStore.getRefreshToken();
  if (!refreshToken) return false;

  if (!refreshPromise) {
    const attempt = async (token: string, retried: boolean): Promise<boolean> => {
      const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: token }),
      });
      if (res.ok) {
        const json = await res.json();
        tokenStore.setTokens(json.data.accessToken, json.data.refreshToken);
        refreshedUser = json.data.user ?? null;
        return true;
      }
      const latest = tokenStore.getRefreshToken();
      if (!retried && latest && latest !== token) return attempt(latest, true);
      return false;
    };
    refreshPromise = attempt(refreshToken, false)
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

async function request<T>(path: string, options: RequestOptions = {}, isRetry = false): Promise<{ data: T; meta?: PaginationMeta }> {
  const url = new URL(`${API_BASE_URL}${path}`);
  if (options.query) {
    for (const [key, value] of Object.entries(options.query)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
  }

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (!options.skipAuth) {
    const token = tokenStore.getAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(url.toString(), {
    method: options.method ?? "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const json = await response.json().catch(() => null);

  if (!response.ok) {
    const error: ApiError = json?.error ?? { code: "INTERNAL_ERROR", message: "Something went wrong." };

    if (response.status === 401 && !options.skipAuth && !isRetry) {
      const refreshed = await tryRefresh();
      if (refreshed) return request<T>(path, options, true);
      tokenStore.clear();
    }

    throw new ApiClientError(response.status, error);
  }

  return { data: json.data, meta: json.meta };
}

export const apiClient = {
  get: <T>(path: string, query?: RequestOptions["query"]) => request<T>(path, { method: "GET", query }),
  post: <T>(path: string, body?: unknown, opts?: Partial<RequestOptions>) => request<T>(path, { method: "POST", body, ...opts }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: "PATCH", body }),
  put: <T>(path: string, body?: unknown) => request<T>(path, { method: "PUT", body }),
  delete: <T>(path: string) => request<T>(path, { method: "DELETE" }),
};

export { API_BASE_URL };
