# Environment configuration

Configuration is validated at startup in `backend/src/config/env.ts`. In `NODE_ENV=production` the backend **refuses to start** if any of these is true:

- the JWT secrets are shorter than 32 characters or contain `change-me`;
- the two JWT secrets are identical;
- `CORS_ORIGIN` contains `*`;
- `NOTIFICATION_SMS_PROVIDER=exotel` is set without `SMS_WEBHOOK_SECRET`.

## Backend (`backend/.env`, or host environment variables — never committed)

| Variable | Default | Required | Notes |
|---|---|---|---|
| `NODE_ENV` | development | | `production` turns on the checks above |
| `PORT` | 4000 | | |
| `API_BASE_PATH` | /api/v1 | | |
| `CORS_ORIGIN` | http://localhost:3000 | prod | Comma-separated exact frontend origins |
| `TRUST_PROXY` | false | prod behind a proxy | `1` or `true` so rate limits use the real client IP |
| `PUBLIC_BACKEND_URL` | — | for SMS delivery reports | Public HTTPS base URL |
| `DATABASE_URL` | — | ✓ | PostgreSQL URL (Neon: use the pooled URL for the app) |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | — | ✓ | `openssl rand -hex 32` each |
| `JWT_ACCESS_TTL` / `JWT_REFRESH_TTL` | 15m / 30d | | |
| `TELEMETRY_MODE` | mock | | `mock` or `thingspeak` ([THINGSPEAK_SETUP.md](THINGSPEAK_SETUP.md)) |
| `THINGSPEAK_BASE_URL` | https://api.thingspeak.com | | |
| `THINGSPEAK_READ_API_KEY` | — | single private channel only | Per-device keys are entered in the app |
| `THINGSPEAK_POLL_INTERVAL_MS` | 20000 | | minimum 5000 |
| `THINGSPEAK_FETCH_RESULTS` | 100 | | entries per poll (1–8000) |
| `THINGSPEAK_TIMEOUT_MS` | 10000 | | |
| `BASELINE_REQUIRED_DAYS` | 14 | | complete days of real (non-simulated) readings before the personal usual range is shown; 1–60 |
| `ML_SERVICE_URL` | — | | Base URL of the private detector service ([ML_BASELINE.md](ML_BASELINE.md)). Unset = detector off |
| `ML_SERVICE_TOKEN` | — | with `ML_SERVICE_URL` | Shared secret, 16+ characters (`openssl rand -hex 24`). Set the same value on the detector service |
| `ML_JOB_INTERVAL_MS` / `ML_REQUEST_TIMEOUT_MS` | 900000 / 90000 | | How often elders are assessed; per-request timeout (allow for a cold start) |
| `DEVICE_STALE_THRESHOLD_MS` / `DEVICE_OFFLINE_THRESHOLD_MS` | 60000 / 180000 | | |
| `CAREGIVER_ACK_TIMEOUT_MS` | **60000** | | Caregiver acknowledgement window |
| `TRUSTED_CONTACT_ESCALATION_TIMEOUT_MS` | 300000 | | Window before the "emergency services due" marker |
| `ESCALATION_CHECK_INTERVAL_MS` | 5000 | | |
| `VOICE_PROVIDER` | mock | | Only the keyword mock exists |
| `NOTIFICATION_EMAIL_PROVIDER` | mock | | Simulated only |
| `NOTIFICATION_SMS_PROVIDER` | mock | | `mock`, `exotel` or `none` |
| `NOTIFICATION_MAX_ATTEMPTS` / `NOTIFICATION_RETRY_BASE_MS` | 3 / 15000 | | |
| `DELIVERY_CHECK_INTERVAL_MS` | 5000 | | |
| `SMS_DEFAULT_COUNTRY_CODE` | 91 | | Applied to 10-digit numbers |
| `EXOTEL_*`, `SMS_WEBHOOK_SECRET` | — | with exotel | See [SMS_AND_ESCALATION.md](SMS_AND_ESCALATION.md) |
| `RUN_BACKGROUND_JOBS` | true | | `false` on HTTP-only instances |
| `LOG_LEVEL` | info | | pino level |
| `AUTH_RATE_LIMIT_MAX` | 20 | | Auth attempts per IP per 15 min. Raise only for local browser QA. |
| `DEMO_PASSWORD_ADMIN`, `DEMO_PASSWORD_CAREGIVER`, `DEMO_PASSWORD_ELDER`, `DEMO_PASSWORD_TRUSTED_CONTACT` | — | seed only | Read from the environment or the git-ignored `local-only/demo-seed.env`. No defaults. |
| `ALLOW_DEMO_SEED` | false | | Never set in production |
| `TEST_DATABASE_URL` | postgres@localhost/gca_test | tests | Tests ignore `.env` |

## Frontend (`frontend/.env.local`, or host environment)

Only public values. Everything prefixed `NEXT_PUBLIC_` is embedded in the browser bundle.

| Variable | Example |
|---|---|
| `NEXT_PUBLIC_API_BASE_URL` | `https://api.example.com/api/v1` |
| `NEXT_PUBLIC_WS_URL` | `https://api.example.com` |

These are also used to build the Content-Security-Policy `connect-src`. Rebuild after changing them.

## Firmware (`firmware/include/secrets.h`, git-ignored)

`WIFI_SSID`, `WIFI_PASSWORD`, `THINGSPEAK_WRITE_API_KEY`, `FALLBACK_SMS_NUMBER`, `FALLBACK_CONFIG_VERSION`. Non-secret tunables are in `firmware/include/config.h`.
