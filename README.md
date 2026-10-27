# GCA — Geriatric Care Assistant

GCA is a care-support platform. A wearable (ESP8266 with an accelerometer, a pulse oximeter and a GSM module) reports possible falls and vitals. A web app then alerts the elder's caregiver and, if nobody responds within 60 seconds, the elder's trusted contacts. Elders, caregivers, trusted contacts and administrators each have their own interface and their own data permissions.

> **GCA is a capstone project, not a medical device.** It does not diagnose. Its fall detection is a prototype threshold rule. Its alerts and notifications do not guarantee anyone's safety, and it does **not** contact emergency services.

## Stack

| Part | Technology |
|---|---|
| `frontend/` | Next.js 14 (App Router), TypeScript, Tailwind CSS, Socket.IO client, PWA |
| `backend/` | Node.js 22, Express, TypeScript, Prisma, PostgreSQL, Socket.IO, zod, pino |
| `firmware/` | PlatformIO, Arduino framework, ESP8266 (LoLin NodeMCU V3), MPU6500, MAX30100, SIM900A |
| Telemetry | ThingSpeak (device writes; backend polls) |
| SMS | Provider abstraction: mock (default), Exotel (optional), none |

```
Wearable ──▶ ThingSpeak ──▶ Backend (alert state machine, consent, jobs) ──▶ Web app (4 roles)
   └─ SIM900A: one local SMS only if ThingSpeak can't be reached within 60 s
```

## Layout

```
Website-GCA/
├── .github/workflows/ci.yml   CI: backend, frontend, firmware
├── frontend/                  Next.js app (deploy root for the frontend)
├── backend/                   Express API + workers + Prisma (deploy root for the backend)
├── firmware/                  PlatformIO ESP8266 project
├── loadtest/                  k6 script for staging
└── docs/                      Guides (start at docs/README.md)
```

## Quick start (local)

```bash
# backend (create local-only/demo-seed.env first — docs/DEMO_ACCOUNTS.md)
cd backend && cp .env.example .env    # set DATABASE_URL (a dev database) and the JWT secrets
npm ci && npx prisma migrate deploy && npm run prisma:seed && npm run dev

# frontend (new terminal)
cd frontend && cp .env.example .env.local && npm ci && npm run dev   # http://localhost:3000
```

Demo household (development only): `devendra@gca.test` (elder), `kavita@gca.test` (caregiver), `aarav@gca.test` (trusted contact), `lakshay@gca.test` (admin). Passwords live only in the git-ignored `local-only/` folder; see [DEMO_ACCOUNTS.md](docs/DEMO_ACCOUNTS.md).

Firmware: `cd firmware && pio run -e nodemcuv2` (see [FIRMWARE_SETUP.md](docs/FIRMWARE_SETUP.md)).

## Current capability (details in [IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md))

| Area | Status |
|---|---|
| Emergency escalation (60 s caregiver deadline → trusted contacts), acknowledge/resolve/false positive | Implemented and tested |
| Consent-enforced data sharing (REST and realtime) | Implemented and tested |
| Medication schedules (timezone-aware), reminders, reports | Implemented and tested |
| ThingSpeak telemetry with fall deduplication | Implemented; real-channel validation pending |
| SMS | Simulated by default; Exotel adapter built but not live-tested (provider and DLT approval pending) |
| Web UI (4 roles) | Redesigned and browser-tested with Playwright at 9 widths (320–1920 px) on simulated data |
| Firmware | Builds, logic unit-tested; **physical hardware testing pending** |
| Voice assistant | Keyword-based (EN/partial HI) with typed fallback; no ML speech model |
| Health baseline / anomaly model | Not implemented (no invented outputs) |
| Deployment | Not configured yet; see [DEPLOYMENT.md](docs/DEPLOYMENT.md) |
| Scale | One local load measurement only; no capacity guarantee |

## Important limitations
- A fall reaches someone only if the wearable is powered, worn and working, and has Wi-Fi or GSM coverage, and someone responds.
- SMS states show what the provider confirmed. "Accepted" is not "delivered".
- Simulated telemetry and SMS are always labelled as simulated.

## Documentation
[docs/README.md](docs/README.md) lists every guide: architecture, environment, ThingSpeak setup, SMS and escalation, firmware, database, security, deployment, testing, operations.
