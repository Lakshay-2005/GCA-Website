<p align="center"><img src="frontend/public/icons/icon.svg" alt="Sahaay mark" width="72"></p>

<h1 align="center">Sahaay · Geriatric Care Assistant (GCA)</h1>

<p align="center"><em>A warm watercolour afternoon with someone who cares.</em><br>Helping older parents live independently at home, with a gentle wristband, a voice companion that speaks their language, and a trusted circle of people nearby.</p>

<p align="center"><img src="docs/screenshots/login-laptop.png" alt="Sahaay sign-in screen" width="820"></p>

Sahaay (the product name of GCA) is a care-support platform. A wearable (ESP8266 with an accelerometer, a pulse oximeter and a GSM module) reports possible falls and vitals. A web app then alerts the elder's caregiver and, if nobody responds within 60 seconds, the elder's trusted contacts. Elders, caregivers, trusted contacts and administrators each have their own interface and their own data permissions.

> **GCA is a capstone project, not a medical device.** It does not diagnose. Its fall detection is a prototype threshold rule. Its alerts and notifications do not guarantee anyone's safety, and it does **not** contact emergency services.

**Contents:** [Screens](#screens) · [What each role can do](#what-each-role-can-do) · [Architecture](#architecture) · [Alert lifecycle](#alert-lifecycle) · [Database schema](#database-schema) · [API](#api-surface) · [Stack](#stack) · [Repository layout](#repository-layout) · [Quick start](#quick-start-local) · [What works and what doesn't](#what-works-and-what-doesnt) · [Docs](#documentation)

---

## Screens

Every role has a laptop workspace and a phone layout that behaves like an app (top bar, floating tab bar). The look follows the **Sahaay brand kit**: cream paper, blush rose, soft sage, teal for care and a touch of peach, with red kept for real emergencies only. Headlines and big numbers are set in **Fraunces**, everything else in **Nunito Sans**. Hand-drawn gouache objects (chai, a pill organiser, the wristband, caring hands) appear in empty states, page headers and the sign-in screen, framed in the signature leaf shape. Light, Dark and Auto themes are available to everyone; dark mode is a warm night paper, not a cold grey.

The screenshots below are from the live demo household. Its wearable data is **simulated**, and at the time of capture it had several open test fall alerts, so the emergency states are visible.

### Elder: Today

| Laptop | Phone |
|---|---|
| <img src="docs/screenshots/elder-laptop.png" alt="Elder Today on a laptop" width="640"> | <img src="docs/screenshots/elder-mobile.png" alt="Elder Today on a phone" width="220"> |
| <img src="docs/screenshots/elder-laptop-dark.png" alt="Elder Today, dark theme" width="640"> | <img src="docs/screenshots/elder-mobile-dark.png" alt="Elder Today on a phone, dark theme" width="220"> |

### Elder: Medicine and Help

| Laptop | Phone |
|---|---|
| <img src="docs/screenshots/elder-medications-laptop.png" alt="Elder medicine on a laptop" width="640"> | <img src="docs/screenshots/elder-medications-mobile.png" alt="Elder medicine on a phone" width="220"> |
| <img src="docs/screenshots/elder-emergency-laptop.png" alt="Elder help page on a laptop" width="640"> | <img src="docs/screenshots/elder-emergency-mobile.png" alt="Elder help page on a phone" width="220"> |

### Elder: Sage, the voice companion

| Laptop | Phone |
|---|---|
| <img src="docs/screenshots/elder-voice-laptop.png" alt="Sage voice companion on a laptop" width="640"> | <img src="docs/screenshots/elder-voice-mobile.png" alt="Sage voice companion on a phone" width="220"> |

### Caregiver: Now (triage) and Alerts

| Laptop | Phone |
|---|---|
| <img src="docs/screenshots/caregiver-laptop.png" alt="Caregiver triage on a laptop" width="640"> | <img src="docs/screenshots/caregiver-mobile.png" alt="Caregiver triage on a phone" width="220"> |
| <img src="docs/screenshots/caregiver-laptop-dark.png" alt="Caregiver triage, dark theme" width="640"> | <img src="docs/screenshots/caregiver-mobile-dark.png" alt="Caregiver triage on a phone, dark theme" width="220"> |
| <img src="docs/screenshots/caregiver-alerts-laptop.png" alt="Caregiver alert inbox on a laptop" width="640"> | <img src="docs/screenshots/caregiver-alerts-mobile.png" alt="Caregiver alert inbox on a phone" width="220"> |

### Trusted contact

| Laptop | Phone |
|---|---|
| <img src="docs/screenshots/contact-laptop.png" alt="Trusted contact home on a laptop" width="640"> | <img src="docs/screenshots/contact-mobile.png" alt="Trusted contact home on a phone" width="220"> |
| <img src="docs/screenshots/contact-laptop-dark.png" alt="Trusted contact home, dark theme" width="640"> | <img src="docs/screenshots/contact-mobile-dark.png" alt="Trusted contact home on a phone, dark theme" width="220"> |

### Admin

| Laptop | Phone |
|---|---|
| <img src="docs/screenshots/admin-laptop.png" alt="Admin system health on a laptop" width="640"> | <img src="docs/screenshots/admin-mobile.png" alt="Admin system health on a phone" width="220"> |
| <img src="docs/screenshots/admin-users-laptop-dark.png" alt="Admin users, dark theme" width="640"> | <img src="docs/screenshots/admin-users-mobile-dark.png" alt="Admin users on a phone, dark theme" width="220"> |

### Sign in

| Laptop | Phone |
|---|---|
| <img src="docs/screenshots/login-laptop-dark.png" alt="Sign-in on a laptop, dark theme" width="640"> | <img src="docs/screenshots/login-mobile.png" alt="Sign-in on a phone" width="220"> |

More screenshots, including dark versions of every screen above, are in [`docs/screenshots/`](docs/screenshots/).

---

## What each role can do

| Role | Main screens | Key actions |
|---|---|---|
| **Elder** | Today, Medicine, Health, Help, Talk (voice), Profile | See whether the wearable is reporting; record a dose as **taken**, **snooze 10 min** or **skip**; send an SOS (tap, then confirm); cancel a fall or SOS with **"I'm OK"**; see who gets told; choose what family can see |
| **Caregiver** | Now (triage), People, Alerts, Reports, Devices | Acknowledge, resolve or mark a false alarm, with a live countdown before family is alerted; J/K/A keyboard triage; manage medicines, trusted contacts and devices; generate reports |
| **Trusted contact** | Home, Reports, Updates | Get a full-screen takeover when an emergency is escalated to them; **"I'm on it"** (acknowledge, never resolve); message the caregiver; see only what the elder has consented to |
| **Admin** | Overview, Users, Links, Devices, Audit | Live system health; manage accounts and caregiver links; register and assign devices; audit trail. Admins never see elder health data |

Staff consoles (caregiver, admin) also have **Ctrl/⌘ + K** quick navigation.

---

## Architecture

```mermaid
flowchart LR
  subgraph Wearable["Wearable (ESP8266)"]
    IMU["MPU6500<br/>fall rule"]
    PPG["MAX30100<br/>HR / SpO₂"]
    GSM["SIM900A"]
  end

  TS[("ThingSpeak<br/>channel")]

  subgraph Backend["Backend · Node 22 / Express / Prisma"]
    API["REST API /api/v1<br/>auth · RBAC · consent · zod"]
    JOBS["Workers<br/>telemetry poll · escalation<br/>dose status · SMS delivery"]
    RT["Socket.IO<br/>per-elder rooms"]
  end

  DB[("PostgreSQL<br/>(Neon)")]
  SMS["SMS provider<br/>mock · Exotel"]

  subgraph Web["Web app · Next.js 14 PWA"]
    E["Elder"]
    C["Caregiver"]
    T["Trusted contact"]
    A["Admin"]
  end

  IMU --> TS
  PPG --> TS
  GSM -. "fallback SMS if ThingSpeak<br/>is unreachable for 60 s" .-> SMS
  TS -- "polled every 20 s" --> JOBS
  JOBS <--> DB
  API <--> DB
  JOBS --> RT
  JOBS --> SMS
  API <-- "HTTPS + JWT" --> Web
  RT -- "live events" --> Web
```

- **Authorization happens in the backend only.** Every request is checked for role, relationship to the elder and, for trusted contacts, the elder's consent. The same rules filter realtime events.
- **Workers are idempotent.** Escalation, dose transitions and SMS sends use conditional updates and idempotency keys, so overlapping runs or instances act exactly once.
- **The frontend is honest by design.** It never shows "all clear" when the wearable is missing, stale or offline. Simulated data and SMS are always labelled, and "accepted by provider" is never shown as "delivered".

---

## Alert lifecycle

```mermaid
stateDiagram-v2
  [*] --> DETECTED: fall / SOS / missed dose / device offline
  DETECTED --> NOTIFIED: caregivers notified (in-app + SMS)
  NOTIFIED --> ACKNOWLEDGED: caregiver acknowledges
  NOTIFIED --> ESCALATED: 60 s with no acknowledgement
  ESCALATED --> ACKNOWLEDGED: caregiver or trusted contact acknowledges
  NOTIFIED --> CANCELLED: elder taps "I'm OK" (fall / SOS)
  ESCALATED --> CANCELLED: elder taps "I'm OK"
  ACKNOWLEDGED --> CANCELLED: elder taps "I'm OK"
  ACKNOWLEDGED --> RESOLVED: caregiver resolves
  NOTIFIED --> RESOLVED
  ESCALATED --> RESOLVED
  NOTIFIED --> FALSE_POSITIVE: caregiver marks false alarm
  ACKNOWLEDGED --> FALSE_POSITIVE
  RESOLVED --> [*]
  CANCELLED --> [*]
  FALSE_POSITIVE --> [*]
```

Acknowledging never closes an alert; only the caregiver resolves it (or the elder cancels a fall/SOS). Terminal states never change again, so late or out-of-order events can't reopen an alert. Details: [SMS_AND_ESCALATION.md](docs/SMS_AND_ESCALATION.md).

---

## Database schema

PostgreSQL via Prisma (`backend/prisma/schema.prisma`, migrations in `backend/prisma/migrations/`). Core entities and relations:

```mermaid
erDiagram
  User ||--o| Elder : "has profile (role ELDER)"
  User ||--o{ CaregiverRelationship : "cares for"
  Elder ||--o{ CaregiverRelationship : "cared for by"
  User ||--o{ TrustedContactRelationship : "is contact"
  Elder ||--o{ TrustedContactRelationship : "has contacts"
  Elder ||--o{ Consent : grants
  User ||--o{ Consent : "is grantee"
  Elder ||--o{ Device : wears
  Device ||--o| TelemetrySource : "reads from"
  Device ||--o{ TelemetryReading : produces
  Elder ||--o{ TelemetryReading : has
  Elder ||--o{ Alert : raises
  Device ||--o{ Alert : detects
  Alert ||--o{ AlertTimelineEvent : records
  Alert ||--o| Emergency : "escalation detail"
  Alert ||--o{ Notification : triggers
  Notification ||--o{ NotificationDelivery : "sent as (SMS)"
  User ||--o{ Notification : receives
  Elder ||--o{ Medication : takes
  Medication ||--o{ MedicationDose : schedules
  Elder ||--o{ Reminder : has
  Elder ||--o{ Report : "summarised in"
  User ||--o{ AuditLog : performs
  User ||--o{ RefreshToken : "signs in with"

  User {
    uuid id PK
    string email UK
    string passwordHash
    enum role "ELDER | CAREGIVER | TRUSTED_CONTACT | ADMIN"
    enum status
    datetime deletedAt
  }
  Elder {
    uuid id PK
    uuid userId FK
    string timezone
    enum interfaceMode
    string medicalHistory
  }
  Device {
    uuid id PK
    string deviceIdentifier UK
    enum status
    uuid elderId FK
    int lastHeartRate
    int lastSpo2
    datetime lastTelemetryAt
    bool lastTelemetrySimulated
  }
  TelemetryReading {
    uuid id PK
    uuid deviceId FK
    int heartRate
    int spo2
    bool fallStatus
    int sourceEntryId
    bool simulated
  }
  Alert {
    uuid id PK
    uuid elderId FK
    enum type "FALL | SOS | MEDICATION_MISSED | ..."
    enum severity
    enum status
    enum currentEscalationTier
    datetime ackDeadlineAt
    datetime acknowledgedAt
    datetime resolvedAt
    string dedupeKey
  }
  Medication {
    uuid id PK
    uuid elderId FK
    string name
    string dosage
    string[] scheduleTimes
    bool isActive
  }
  MedicationDose {
    uuid id PK
    uuid medicationId FK
    datetime scheduledFor
    enum status "UPCOMING | DUE | TAKEN | DELAYED | MISSED | SKIPPED"
    datetime snoozedUntil
    datetime confirmedAt
  }
  Consent {
    uuid id PK
    uuid elderId FK
    uuid granteeUserId FK
    enum category
    bool isGranted
  }
  NotificationDelivery {
    uuid id PK
    string idempotencyKey UK
    enum status "QUEUED | ACCEPTED | DELIVERED | FAILED | SIMULATED | ..."
    int attempts
  }
```

Other tables: `PasswordResetToken`, `VoiceInteraction`, `Report`, `Reminder`, `AuditLog`. Migrations and backups: [DATABASE_AND_MIGRATIONS.md](docs/DATABASE_AND_MIGRATIONS.md).

---

## API surface

All routes are under `/api/v1`, use JWT access tokens (with refresh), and validate input with zod.

| Area | Routes |
|---|---|
| Auth | `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/forgot-password`, `/auth/reset-password`, `GET /auth/me` |
| Elders | `GET /elders`, `GET/PATCH /elders/:id`, `GET /elders/:id/dashboard`, `/vitals/latest`, `/vitals/history`, `/telemetry/status`, `/trusted-contacts`, `/access` (consent), `/emergency`, `/medications`, `/reports`, `/reminders` |
| Alerts | `GET /alerts`, `GET /alerts/:id`, `POST /alerts/:id/acknowledge`, `/resolve`, `/false-positive`, `/cancel` (elder "I'm OK"), `GET /alerts/:id/timeline`, `/deliveries` |
| Emergencies | `POST /emergencies/sos`, `POST /emergencies/:id/escalate` |
| Medication | `PATCH/DELETE /medications/:id`, `GET /medications/:id/history`, `POST /medications/:id/confirm`, `/skip`, `/snooze` |
| Devices & telemetry | `/devices/*` (register, assign, poll health, simulate in mock mode) |
| Dashboards | `GET /caregiver/dashboard`, `GET /trusted-contact/dashboard` |
| Other | `/notifications`, `/reports/:id`, `/voice/process`, `/reminders/:id/cancel`, `/admin/*`, `/audit-logs`, `GET /health` |

Realtime (Socket.IO): `alert.created/updated/acknowledged/escalated/resolved`, `telemetry.updated`, `device.updated`, `medication.updated`, filtered by the same access and consent rules as REST.

---

## Stack

| Part | Technology |
|---|---|
| `frontend/` | Next.js 14 (App Router), TypeScript, Tailwind CSS, `motion` (animation), `sonner` (toasts), Socket.IO client, PWA; self-hosted Fraunces and Nunito Sans (Sahaay brand kit) |
| `backend/` | Node.js 22, Express, TypeScript, Prisma, PostgreSQL, Socket.IO, zod, pino |
| `firmware/` | PlatformIO, Arduino framework, ESP8266 (LoLin NodeMCU V3), MPU6500, MAX30100, SIM900A |
| Telemetry | ThingSpeak (device writes; backend polls) |
| SMS | Provider abstraction: mock (default), Exotel (optional), none |
| CI | GitHub Actions: backend (lint, typecheck, migrations on an empty DB, tests, seed idempotency), frontend (lint, typecheck, tests, build), firmware (build + host tests) |

---

## Repository layout

```
Website-GCA/
├── .github/workflows/ci.yml   CI: backend, frontend, firmware
├── frontend/                  Next.js app (deploy root for the frontend)
│   ├── src/app/               routes per role: elder/, caregiver/, contact/, admin/, login/ …
│   ├── src/components/        ui/ (design system), layout/ (shell, nav, theme), domain/ (alerts, doses, vitals)
│   ├── src/lib/               API client, auth, realtime, theme, labels
│   └── e2e/                   Playwright visual audit + workflow scripts
├── backend/                   Express API + workers + Prisma (deploy root for the backend)
│   ├── src/                   routes, controllers, services, domain (alert state machine), jobs, integrations
│   ├── prisma/                schema, migrations, demo seed
│   └── tests/                 unit + integration tests (real PostgreSQL)
├── ml/                        Personal-baseline ML research pipeline (synthetic data)
├── firmware/                  PlatformIO ESP8266 project
├── loadtest/                  k6 script for staging
└── docs/                      Guides (start at docs/README.md); screenshots/ for this README
```

---

## Quick start (local)

```bash
# backend (create local-only/demo-seed.env first — docs/DEMO_ACCOUNTS.md)
cd backend && cp .env.example .env    # set DATABASE_URL (a dev database) and the JWT secrets
npm ci && npx prisma migrate deploy && npm run prisma:seed && npm run dev

# frontend (new terminal)
cd frontend && cp .env.example .env.local && npm ci && npm run dev   # http://localhost:3000
```

On Windows PowerShell 5.1, run the commands one at a time (it does not support `&&`).

Demo household (development only): `devendra@gca.test` (elder), `kavita@gca.test` (caregiver), `aarav@gca.test` (trusted contact), `lakshay@gca.test` (admin). Passwords live only in the git-ignored `local-only/` folder; see [DEMO_ACCOUNTS.md](docs/DEMO_ACCOUNTS.md).

Firmware: `cd firmware && pio run -e nodemcuv2` (see [FIRMWARE_SETUP.md](docs/FIRMWARE_SETUP.md)).

---

## What works and what doesn't

Details are in [IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md). Prototype connection progress, next steps and how the deployed setup works: **[PROJECT_STATUS.md](docs/PROJECT_STATUS.md)**.

| Area | Status |
|---|---|
| Emergency escalation (60 s caregiver deadline → trusted contacts); acknowledge / resolve / false positive | ✅ Implemented and tested |
| Elder "I'm OK" cancel for falls and SOS | ✅ Implemented and tested (API); UI flow covered by the workflow script |
| Consent-enforced data sharing (REST and realtime) | ✅ Implemented and tested |
| Medication schedules (timezone-aware), reminders, taken / snooze / skip, adherence reports | ✅ Implemented and tested |
| Web UI, 4 roles, laptop and phone, light and dark | ✅ Redesigned; browser-checked with Playwright on simulated data |
| ThingSpeak telemetry with fall deduplication | ✅ Live: the prototype uploads to a real channel and the demo device shows real data |
| Emergency settings on the website (response windows, SMS text, wearable backup number and text) | ✅ Implemented; the wearable pulls them every 5 min |
| Wearable Wi-Fi setup portal (`GCA-Setup`, 5 s button hold) | ✅ Implemented (firmware 0.3.0) |
| SMS | 🟡 Simulated by default; Exotel adapter built but not live-tested (provider and India DLT approval pending) |
| Firmware | 🟡 Flashed to the prototype; Wi-Fi, ThingSpeak and remote config verified. **Sensor wiring currently not detected**, and the fall and SIM900A tests are pending |
| Voice assistant | 🟡 Keyword-based (EN / partial HI) with typed fallback; no ML speech model |
| Personal usual range (HR/SpO₂, 14 days) | ✅ Informational; no alerts raised |
| Deep-learning detector (`ml/`) | 🧪 Shadow mode: findings are logged and shown to caregivers, never sent as alerts; synthetic-data only ([docs/ML_BASELINE.md](docs/ML_BASELINE.md)) |
| Deployment / hosting | ❌ Not configured yet; see [DEPLOYMENT.md](docs/DEPLOYMENT.md) |
| Scale | ❌ One local load measurement only; no capacity guarantee |
| Assistive-technology testing (screen readers, real phones, Safari/Firefox) | ❌ Not done yet |

### Important limitations
- A fall reaches someone only if the wearable is powered, worn and working, has Wi-Fi or GSM coverage, and someone responds.
- SMS states show what the provider confirmed. "Accepted" is not "delivered".
- Simulated telemetry and SMS are always labelled as simulated.
- Vital-sign range words ("Typical range", "A little low") are general reference ranges, not a diagnosis.

---

## Documentation

[docs/README.md](docs/README.md) lists every guide: architecture, environment, ThingSpeak setup, SMS and escalation, firmware, database, security, deployment, testing, operations, UI and routes ([UI_AND_ROUTES.md](docs/UI_AND_ROUTES.md)) and the redesign research ([UI_REDESIGN_PLAN.md](docs/UI_REDESIGN_PLAN.md)).
