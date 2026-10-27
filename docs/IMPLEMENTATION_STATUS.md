# Implementation status (2026-10-27)

Legend:

- **Done** — implemented and covered by automated tests or builds.
- **Partial** — works with stated gaps.
- **Simulated** — a development stand-in, labelled as such in the UI.
- **Unconfigured** — implemented but needs external setup.
- **Unverified** — built, but not tested on real hardware or services.
- **Blocked** — needs an external account or approval.

## Platform

| Area | Status | Notes |
|---|---|---|
| Monorepo (`frontend/`, `backend/`, `firmware/`, `docs/`) | Done | Frontend and backend history preserved |
| CI (backend, frontend, firmware) | Done | `.github/workflows/ci.yml`; first remote run happens on push |
| Deployment | Unconfigured | No hosting was connected; see [DEPLOYMENT.md](DEPLOYMENT.md) |

## Backend

| Area | Status | Notes |
|---|---|---|
| Auth (JWT rotation, reuse detection, production config checks) | Done | |
| Role, relationship and consent enforcement (REST and realtime) | Done | Admins have no clinical access |
| Emergency state machine, 60 s caregiver deadline, trusted-contact escalation | Done | Multi-instance safe; race tests |
| Emergency-services tier | Partial (by design) | Marker plus "call 112" notices only. **No integration contacts emergency services.** |
| In-app notifications | Done | |
| SMS delivery pipeline (states, retries, idempotency) | Done | |
| SMS — mock provider | Simulated | Default |
| SMS — Exotel adapter + delivery-report webhook | Unverified / Blocked | Built from the official docs and unit-tested. Needs an Exotel account, DLT entity, approved templates and a public HTTPS URL. **Provider not yet chosen.** |
| Email | Simulated | Password reset links are logged in development only. No real email provider. |
| ThingSpeak polling (incremental, validated, deduped, health) | Done / Unverified | Tested with synthetic entries. Not yet run against your real channel. |
| Telemetry mock mode | Simulated | Labelled; never invents falls |
| Medication schedule (timezone-aware), dose confirmation, missed-dose alerts | Done | |
| Reports (explicit generation, consent-scoped) | Done | Informational, not clinical |
| Reminders (typed + voice) | Done | Delivered as in-app notifications |
| Voice understanding | Simulated | Keyword matcher (EN; partial Hindi). Speech-to-text and text-to-speech use the browser Web Speech API where available; typed input always works. No ML speech model. |
| 14-day baseline / anomaly model | Not implemented | No `HEALTH_ANOMALY` alerts are generated. A model would need ≥14 days of ≥80 % complete, non-simulated readings per elder and should plug in as a provider like voice. No outputs are shown or invented. |
| Data retention jobs | Not implemented | Documented recommendation |
| Multi-instance realtime and rate limits | Partial | Single instance is correct; a Redis/Postgres adapter is needed for more ([ARCHITECTURE.md](ARCHITECTURE.md)) |

## Frontend

| Area | Status | Notes |
|---|---|---|
| Four role experiences, dark caregiver/admin console, light elder/contact UI | Done / Unverified visually | Builds and typechecks. **Not yet visually reviewed in a browser** at the target widths. |
| Elder status banner (no false all-clear) | Done | Unit-tested |
| Escalation timeline, delivery status, trusted-contact acknowledgement | Done | |
| Consent management UI | Done (caregiver) | The elder can change consent via the API; there is no elder-facing consent screen yet |
| Hindi | Partial | The voice assistant handles Hindi input and replies. The UI chrome is English only — **not** a full Hindi localization. |
| Token storage | Partial | Access token in memory; refresh token in `localStorage` with CSP ([SECURITY_AND_PRIVACY.md](SECURITY_AND_PRIVACY.md)) |
| PWA service worker | Existing | Unchanged by this work |

## Firmware

| Area | Status | Notes |
|---|---|---|
| PlatformIO project builds (ESP8266) | Done | CI builds it with placeholder secrets |
| Fall detector, fallback policy, SIM900A driver | Done (host tests) / Unverified on hardware | 11 native tests |
| MPU6500 at ±8 g via raw registers | Unverified on hardware | |
| MAX30100 vitals | Unverified on hardware | A MAX30102 is not supported (use the no-pulse build) |
| SIM900A SMS fallback | Unverified on hardware / network | Needs a SIM, coverage and power testing |
| Thresholds | Prototype | Not clinically validated; tune per [firmware/README.md](../firmware/README.md) |

## Load and scale
One local single-instance measurement (see [TESTING_AND_ACCEPTANCE.md](TESTING_AND_ACCEPTANCE.md#load-test)). **No validated capacity claim.** A staging load test with realistic data is still required.

## Owner actions outstanding
1. Rotate the ThingSpeak write key and Wi-Fi password exposed in the original hardware document.
2. Apply the new database migration to Neon ([DATABASE_AND_MIGRATIONS.md](DATABASE_AND_MIGRATIONS.md)).
3. Create the ThingSpeak channel and assign the device ([THINGSPEAK_SETUP.md](THINGSPEAK_SETUP.md)).
4. Choose an SMS provider; register DLT templates; configure the webhook.
5. Choose hosting and connect it to the monorepo ([DEPLOYMENT.md](DEPLOYMENT.md)).
6. Physical hardware acceptance ([FIRMWARE_SETUP.md](FIRMWARE_SETUP.md#5-physical-acceptance-checklist-not-yet-performed)).
7. Browser and responsive walkthrough ([TESTING_AND_ACCEPTANCE.md](TESTING_AND_ACCEPTANCE.md#manual-acceptance-walkthrough-demo-household-telemetry_modemock)).
8. Archive the `GCA-backend` repository once satisfied.
