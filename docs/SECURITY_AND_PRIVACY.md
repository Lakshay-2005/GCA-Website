# Security and privacy

GCA is a care-support capstone. It is **not a clinically validated medical device**: it does not diagnose, and its readings and alerts do not guarantee anyone's safety.

## Trust boundaries

| Boundary | Trusted? | Controls |
|---|---|---|
| Browser (all roles) | No | Every check is server-side. Role-based routing in the UI is a convenience only. |
| Backend API | Yes | JWT auth, relationship + consent checks per request, zod validation, rate limits |
| PostgreSQL | Yes | Reachable only by the backend; TLS (`sslmode=require`) on Neon |
| ThingSpeak | Partially | Data is validated and range-checked on ingest. Anyone holding the write key can inject readings. |
| Wearable | No | Secrets in its flash are extractable; it holds only a ThingSpeak write key, Wi-Fi credentials and a fallback number — no backend credential |
| SMS provider webhook | No | Secret token in the URL (constant-time compare); idempotent, monotonic updates |

## Authentication
- Passwords are hashed with bcrypt (12 rounds).
- Access JWT (HS256 pinned, 15 min) plus a refresh JWT (30 d). The refresh token is stored server-side as a SHA-256 hash.
- Refresh tokens rotate on every use, atomically (one request wins). **Reuse detection:** if a token that was already rotated is presented again after a 30 s grace window, every session for that user is revoked and an audit event is written.
- Disabling or deleting an account revokes its refresh tokens and disconnects its sockets. Deleted accounts can't log in.
- Password reset tokens are single-use, valid for 1 hour, stored hashed, and don't reveal whether an account exists. Email delivery is simulated: the reset link is logged in development only.

### Browser token storage
- The access token lives **in memory only**.
- The refresh token is in `localStorage`, so the session survives a reload.
- A strict Content-Security-Policy (`frontend/next.config.js`) restricts script sources and connection targets to reduce XSS impact.
- **Residual risk:** an XSS bug could still steal the refresh token. Moving it to an `HttpOnly; Secure; SameSite` cookie requires the frontend and the API to share a site (e.g. `app.example.com` and `api.example.com`), plus CSRF protection on `/auth/refresh`. Do that once production domains are fixed.

## Authorization and consent
- `assertElderAccess` resolves the caller's relation to the elder (SELF, CAREGIVER, TRUSTED_CONTACT or NONE). Changing IDs in a request can't reach another elder's data.
- **Admins have no implicit elder access.** They get 403 on elder, alert, vitals and report endpoints and never join elder socket rooms. Admin operations (`/admin/elders`, `/admin/relationships`, `/admin/devices`) return names, emails and identifiers only. Admins can link caregivers and deactivate links, but cannot add trusted contacts or change consent, and an ADMIN account can never be linked as a caregiver.
- **Trusted contacts:**
  - see only CRITICAL/EMERGENCY alerts;
  - see sensor snapshots only with HEART_RATE consent;
  - see vitals over REST and realtime only with HEART_RATE consent;
  - see medication only with MEDICATION consent;
  - see report types by consent (one function decides list, detail and generation);
  - can acknowledge, but never resolve.
- Consent can only be granted to an *active trusted contact of that elder*. Consent changes and relationship removals re-sync live socket rooms immediately.
- Medication dose confirmation requires the dose to belong to the medication in the URL and to be due. Confirming twice is rejected.
- Device assignment requires a caregiver relationship with the elder. Device read keys are write-only.

## Abuse protection
- Rate limits (per IP, in memory): auth 20 per 15 min; SOS 10/min; alert actions and report generation 60/min; general 300/min; webhooks 600/min. Behind a proxy, set `TRUST_PROXY`. With several instances, use a shared store.
- Request bodies are limited to 100 KB JSON; webhook bodies to 16 KB.
- Every list endpoint is paginated with `limit ≤ 100`.

## Headers
- API: Helmet defaults with a cross-origin resource policy for the separate frontend origin. `x-powered-by` is disabled. CORS is an explicit allow-list.
- Frontend: CSP, `X-Frame-Options: DENY`, `nosniff`, a strict referrer policy, and a Permissions-Policy that allows only the microphone (for voice).

## Secrets
- `.env*` (except `.env.example`) and `firmware/include/secrets.h` are git-ignored.
- History was scanned (count-only) for the credentials found in the original hardware document. None are present in Git. Only a **redacted** copy of that document is committed.
- **Action required:** rotate the ThingSpeak write key and change the Wi-Fi password that appeared in the original `Hardware Integration.docx`, following [CREDENTIAL_ROTATION.md](CREDENTIAL_ROTATION.md). The phone number that appeared there should be considered exposed.
- Demo account passwords are random, per account, and kept in git-ignored `local-only/` ([DEMO_ACCOUNTS.md](DEMO_ACCOUNTS.md)). The previous shared demo password exists in older commits. It was a development-only value and is invalidated once the seed migrates those accounts; history was not rewritten.
- Logs redact authorization headers, passwords and tokens. Request logs strip query strings. SMS bodies are never logged in production. Admin health never contains secrets or phone numbers. Delivery destinations are masked in every API response.

## Audit
`audit_logs` records:
- logins (success and failure), logout, refresh-token reuse, registration and password resets;
- admin user changes and status changes;
- device registration, assignment, enable/disable and simulation;
- medication create, update and confirm;
- consent changes and trusted-contact add/remove;
- alert acknowledge, resolve, false positive and manual escalation;
- report generation and reminder creation.

Alert timelines record every transition with its actor.

## Data retention
See [DATABASE_AND_MIGRATIONS.md](DATABASE_AND_MIGRATIONS.md#retention-recommended-not-automated-yet). Provider callback payloads are not stored, only the normalized status and provider status string.

## Deployment requirements
- HTTPS for both the frontend and the API. This is required for the webhook secret and for the microphone permission.
- Production JWT secrets (enforced at startup).
- `CORS_ORIGIN` set to the exact frontend origin.
- `TRUST_PROXY` set when behind a load balancer.
- Run migrations from one place (see [DEPLOYMENT.md](DEPLOYMENT.md)).
- Never run the demo seed in production (it refuses unless `ALLOW_DEMO_SEED=true`).
