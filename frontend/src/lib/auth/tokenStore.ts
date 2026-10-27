/**
 * Client-side session storage.
 *
 * - The short-lived access token (15 min) is kept in memory only, so it is not
 *   persisted where other scripts could read it later.
 * - The refresh token is persisted in localStorage so a reload keeps the user
 *   signed in. It is rotated on every use and the backend revokes all sessions
 *   if a rotated token is replayed (theft detection).
 *
 * Residual risk: a successful XSS could still read the refresh token. An
 * httpOnly cookie would remove that, but requires the frontend and API to share
 * a site (same parent domain) for the cookie to be sent reliably; see
 * docs/SECURITY_AND_PRIVACY.md before switching.
 */
const REFRESH_TOKEN_KEY = "gca.refreshToken";
const LEGACY_ACCESS_TOKEN_KEY = "gca.accessToken";

let accessToken: string | null = null;

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export const tokenStore = {
  getAccessToken(): string | null {
    return accessToken;
  },
  getRefreshToken(): string | null {
    return storage()?.getItem(REFRESH_TOKEN_KEY) ?? null;
  },
  setTokens(newAccessToken: string, refreshToken: string) {
    accessToken = newAccessToken;
    const s = storage();
    s?.setItem(REFRESH_TOKEN_KEY, refreshToken);
    s?.removeItem(LEGACY_ACCESS_TOKEN_KEY); // older builds persisted the access token
  },
  clear() {
    accessToken = null;
    const s = storage();
    s?.removeItem(REFRESH_TOKEN_KEY);
    s?.removeItem(LEGACY_ACCESS_TOKEN_KEY);
  },
};
