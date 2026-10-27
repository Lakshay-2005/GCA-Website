# Testing and acceptance

## Automated checks (run 2026-10-27, Windows dev machine; CI repeats them on Ubuntu)

| Check | Command | Result |
|---|---|---|
| Backend lint | `cd backend && npm run lint` | pass (0 warnings) |
| Backend typecheck | `npm run typecheck` | pass |
| Prisma validate / migration drift | `npx prisma migrate deploy` + `migrate diff --exit-code` on a fresh local PostgreSQL 18 | pass, no drift |
| Backend tests | `TEST_DATABASE_URL=… npm test` | **90/90 pass** (11 files, including the real seed script run against the test database) |
| Backend build | `npm run build` | pass |
| Demo seed idempotency | seed run twice | pass |
| Frontend lint / typecheck | `npm run lint`, `npm run typecheck` | pass |
| Frontend tests | `npm test` | 12/12 pass |
| Frontend production build | `npm run build` | pass (all routes compile) |
| Firmware build | `pio run -e nodemcuv2` / `-e nodemcuv2_no_pulse` | pass (RAM 37.4 %, flash 29.2 %) |
| Firmware logic tests | `pio test -e native` | 11/11 pass |
| Workflow syntax | `actionlint .github/workflows/ci.yml` | pass |

### What the backend tests cover
- **Escalation.** The 60 s deadline is measured from caregiver notification. The boundary is checked at −1 ms and at exactly the deadline. An ack before the deadline stops escalation. Ack and the timeout worker racing each other gives a consistent outcome. Six concurrent workers produce exactly one escalation and one SMS per contact. With no caregiver, escalation is due immediately. The emergency-services tier is a marker only. Repeated SOS presses attach to one alert.
- **Trusted contacts.** Their ack is recorded separately and doesn't resolve; the caregiver can still record their own ack afterwards. They can't resolve. Closed alerts reject ack, resolve and escalation. False positive works.
- **Delivery.** Transient failures retry up to the max attempts, then FAILED, with a timeline entry, and the alert stays open and escalates. NOT_CONFIGURED (missing DLT). Missing phone number. Webhook idempotency, with no regression from DELIVERED.
- **Telemetry.** Seq-based and rising-edge fall dedupe; a reused sequence after a firmware reset still raises a new alert (new epoch). Out-of-order samples don't overwrite newer ones. A historical fall flag on first sync is ignored. Range validation.
- **Consent.** No clinical elder fields (medical history, care notes) or snapshots reach a trusted contact through any alert-bearing endpoint (list, detail, timeline, active emergency, dashboard, acknowledge). REST alert visibility and snapshot stripping. Vitals 403. Consent grantee validation. Admin 403s. Reports: list has no side effects, generation is idempotent, detail/generation consent matches the list, and report payloads contain no sensor snapshots.
- **Realtime (live Socket.IO server).** Telemetry reaches a trusted contact only while HEART_RATE consent is granted, and revocation takes effect without reconnecting. Contacts get only sanitized CRITICAL/EMERGENCY alerts. Removing the relationship stops events. Unauthenticated sockets are rejected.
- **Medication.** A dose from another medication is rejected, as is a future dose and a double confirmation. A trusted contact can't confirm.
- **Units.** State machine, timezone conversion (IST, DST zones, local midnight), reminder time parsing, Exotel status mapping, SMS templates, phone normalization, backoff.

### Browser verification (Playwright, 2026-10-27)

Set-up: Chromium driven by `frontend/e2e/*.mjs` against the Next.js **dev server and the production build** (`next build` + `next start`, with the strict production Content-Security-Policy), and a backend on a **local development PostgreSQL**, with `TELEMETRY_MODE=mock` and `NOTIFICATION_SMS_PROVIDER=mock`. Logins go through the real UI using the new demo household.

**Responsive audit (`npm run qa:visual`).** Every App Router route was visited per role — 39 routes, including dynamic alert, elder, medication and device pages, plus the 404.
- Widths: 320, 360, 390, 430, 768, 1024, 1280, 1440 and 1920 px, for **351 route/width combinations**.
- The audit checks horizontal overflow, controls without accessible names, console errors and 5xx responses.
- First pass: overflow at 768 px (sidebar plus tables) and on one 320 px page. Both were fixed; the sidebar now starts at 1024 px and the content column was fixed. Re-run at 320, 768 and 1024: **0 findings**.
- The only remaining console message is the expected 404 response on the not-found route.
- Screenshots were reviewed by eye for the elder, caregiver, contact and admin screens. Issues found and fixed during review:
  - raw enum text;
  - unordered dose lists, and a "Mark as taken" button for doses that weren't due;
  - a check icon on the active-emergency screen;
  - single-tap SOS;
  - a dark sidebar on the elder screens;
  - double-highlighted navigation;
  - links nested inside buttons;
  - ISO timestamps in the timeline;
  - consent toggles that had no effect.

**Production build re-check:** workflows plus the route audit at 390 and 1440 px. No CSP violations, no console errors (apart from the expected 404), and the realtime socket connected ("Live updates on").

**Workflows (`npm run qa:workflows`) — all passed:**
1. Wrong password shows an error.
2. An elder is redirected away from `/admin`.
3. The caregiver acknowledges a simulated fall from the overview queue.
4. The trusted contact acknowledges, the alert stays open, and no Resolve control is shown.
5. The caregiver resolves with a note, and the timeline shows the actor.
6. The elder records a due dose with "I took it" (needs a dose that is due at run time; skipped otherwise — it passed on a run where one was due).
7. SOS needs confirmation (cancel works), then shows the active state.
8. The admin registers a device through the dialog.
9. The admin is redirected away from caregiver pages.

Not covered by the scripts: screen-reader testing with a real assistive technology, physical touch devices, Safari and Firefox.

### Not automated
- Real SMS and Exotel, real ThingSpeak, and physical hardware.

## Load test

Local measurement on 2026-10-27, made with `autocannon` against one backend instance on a laptop with local PostgreSQL. The dataset was the demo household plus test data (tiny). Rate limiting was disabled for this run (`NODE_ENV=test`) and SMS was `none`.

| Endpoint | Concurrency / duration | Throughput | Latency p50 / p97.5 / p99 / max | Errors |
|---|---|---|---|---|
| `GET /caregiver/dashboard` | 50 connections, 20 s | ≈1,250 req/s (25k requests) | 39 / 50 / 56 / 237 ms | none reported |
| `GET /alerts?open=true&limit=20` | 50 connections, 20 s | ≈1,450 req/s (29k requests) | 34 / 43 / 47 / 62 ms | none reported |

**What this does not show:**
- realistic data volume (millions of telemetry rows, many elders per caregiver);
- a remote, Neon-hosted database (network latency per query);
- multiple instances, socket fan-out, write-heavy paths, or the default rate limits.

**No claim is made that GCA supports thousands of concurrent users.** For staging, use `loadtest/k6-api.js` with production-like data, from several load generators (rate limits are per IP), with SMS set to `mock` or `none`.

## Manual acceptance walkthrough (demo household, `TELEMETRY_MODE=mock`)

1. Log in as each role. Each lands on its own area; visiting another role's URL redirects. Caregiver and admin get the dark console; elder and contact get the light UI.
2. **Elder home.** Before any telemetry, the banner reads "Wearable has not sent data yet" (not "all clear"). After about 20 s it shows simulated vitals with a *Simulated* badge.
3. **Caregiver → Devices → GCA-DEMO-0001 → Simulate fall.** An emergency appears on the caregiver dashboard and alert page with a 60 s countdown. The SMS delivery shows *Simulated (not sent)*.
4. **Let it expire.** About 65 s later the alert is *Escalated*, the trusted contact (`aarav@gca.test`) sees it, and their SMS also shows Simulated.
5. **As the trusted contact, Acknowledge.** The status becomes *Acknowledged*, the escalation step reads "Trusted contact responding", and the alert stays open. Resolve is not offered.
6. **As the caregiver, Resolve with a note.** Every view shows Resolved, and the timeline lists each step with its actor.
7. **Repeat with a quick caregiver Acknowledge.** No escalation happens.
8. **Medication.** The caregiver adds a medication due within 15 minutes; the elder confirms it. Confirming again is rejected.
9. **Reports.** Generating *Heart rate trend* as the caregiver works (showing the "simulated data" note). The trusted contact without HEART_RATE consent doesn't see that type. Grant HEART_RATE in Caregiver → elder → Profile → trusted contact toggles: it appears.
10. **Consent revoke while the contact's dashboard is open.** Vitals events stop without a reload.
11. **Voice.** Typing "remind me in 2 minutes to drink water" saves a reminder that appears in *My reminders* and arrives as a notification. "remind me to call" asks for a time instead of pretending.
12. **Admin → System health.** Telemetry shows SIMULATED, SMS shows SIMULATED or NOT CONFIGURED, and job heartbeats are listed. Admin gets 403 on any elder URL.
13. **Network failure.** Stop the backend. The UI shows "Reconnecting" or an error with Retry, and never displays stale data as current.

Record outcomes, browser, viewport (360/390/768/1280/1440/1920 px) and any issues in the table below.

| Date | Tester | Step(s) | Result | Notes |
|---|---|---|---|---|
| | | | | |
