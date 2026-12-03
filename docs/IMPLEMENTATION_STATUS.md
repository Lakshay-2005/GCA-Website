# Implementation status (2026-10-27, finalization pass)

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
| 14-day personal baseline ("usual range") | Done (statistical, informational) | `baseline.engine.ts` learns each elder's usual HR/SpO₂ by time of day from real readings (14 complete days, simulated data excluded) and compares the last hour. Shown on the caregiver Monitoring page. It does **not** raise `HEALTH_ANOMALY` alerts. |
| Deep-learning detector (GRU + safety layer) | Built, shadow mode only | Firmware 0.6.0 reports movement, a quality proxy and off-wrist; `ml/service` runs the frozen model; the backend stores findings and caregivers see them on Monitoring. **No alert is ever raised from it.** Trained only on synthetic data; needs a real-world pilot and clinician sign-off first. See [ML_BASELINE.md](ML_BASELINE.md). |
| Data retention jobs | Not implemented | Documented recommendation |
| Multi-instance realtime and rate limits | Partial | Single instance is correct; a Redis/Postgres adapter is needed for more ([ARCHITECTURE.md](ARCHITECTURE.md)) |

## Frontend

| Area | Status | Notes |
|---|---|---|
| Four role experiences, dark caregiver/admin console, light elder/contact UI | Done; browser-tested | Playwright: every route at 320–1920 px, plus 9 workflow checks, on simulated data. Not tested with real assistive technology or on physical phones. |
| Elder status banner (no false all-clear) | Done | Unit-tested |
| Escalation timeline, delivery status, trusted-contact acknowledgement | Done | |
| Consent management UI | Done (elder and caregiver) | Only the enforced categories (heart rate/oxygen and medicine) are offered |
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

| Admin relationships and device registration/assignment | Done | Names and identifiers only; tests confirm there is no clinical exposure |
| Demo household (Devendra / Kavita / Aarav / Lakshay) | Done locally | Random per-account passwords in git-ignored `local-only/` |
| Neon development database | Migrations applied; reseed pending | Backup taken first. The seed run on Neon was blocked by a permission check, so it is the owner's action. |

## Owner actions outstanding
1. Rotate the ThingSpeak write key and Wi-Fi password exposed in the original hardware document ([CREDENTIAL_ROTATION.md](CREDENTIAL_ROTATION.md)).
2. Run the demo seed against Neon (`cd backend && npm run prisma:seed`). This migrates the old demo accounts to the new IDs and invalidates the old logins.
3. Create the ThingSpeak channel and assign the device ([THINGSPEAK_SETUP.md](THINGSPEAK_SETUP.md)).
4. Choose an SMS provider; register DLT templates; configure the webhook.
5. Choose hosting and connect it to the monorepo ([DEPLOYMENT.md](DEPLOYMENT.md)).
6. Physical hardware acceptance ([FIRMWARE_SETUP.md](FIRMWARE_SETUP.md#5-physical-acceptance-checklist-not-yet-performed)).
7. Manual check on a real phone and with a screen reader ([TESTING_AND_ACCEPTANCE.md](TESTING_AND_ACCEPTANCE.md)).
8. Archive the `GCA-backend` repository once satisfied.
