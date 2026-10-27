# GCA Backend

Node.js + Express + TypeScript REST API for the Geriatric Care Assistant, backed by PostgreSQL
(hosted on [Neon](https://neon.tech)) via Prisma. See [`../docs`](../docs) for the full
architecture, API, database, and security specifications this implementation follows.

## Requirements

- Node.js 20+
- A Neon PostgreSQL database (or any PostgreSQL 14+ instance reachable via a connection string) —
  **no Docker and no local PostgreSQL install are required or expected**.

## Setup

```bash
npm install
cp .env.example .env
# Edit .env and paste your Neon connection string into DATABASE_URL
npm run prisma:generate
npm run prisma:migrate      # creates tables in your Neon database
npm run prisma:seed         # loads demo accounts (see below)
npm run dev                 # starts the API on http://localhost:4000
```

### Demo accounts (after seeding)

| Role | Email | Password |
| --- | --- | --- |
| Platform Administrator | admin@gca.dev | `Password123!` |
| Caregiver | caregiver@gca.dev | `Password123!` |
| Elder | elder@gca.dev | `Password123!` |
| Trusted Contact | contact@gca.dev | `Password123!` |

## Environment Variables

See [`.env.example`](./.env.example) for the full list. Notably:

- `DATABASE_URL` — Neon PostgreSQL connection string (`?sslmode=require`). Never commit a real value.
- `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` — generate with `openssl rand -hex 32`.
- `THINGSPEAK_*` — server-side only; the frontend never sees these.
- `TELEMETRY_MODE` — `mock` (default) generates plausible telemetry in-process so the full
  alert/dashboard/reports pipeline can be tested with no wearable and no ThingSpeak account; set to
  `thingspeak` once the ESP8266 prototype is uploading to a real channel. Nothing else in the app
  changes when switching — see `src/integrations/thingspeak/provider.ts`.
- Alert escalation timers, device staleness thresholds, and telemetry polling interval are all
  configurable here rather than hard-coded (per docs/14 §14, docs/06 §13).

## Architecture

```
src/
├── config/         Environment loading & validation (zod)
├── routes/v1/       Express routers — thin, delegate to controllers
├── controllers/      Request/response mapping only
├── services/          Business logic (the bulk of the application)
├── middleware/         auth, authorization, validation, rate limiting, error handling
├── integrations/
│   ├── thingspeak/       ThingSpeak client/parser/mapper — the ONLY module aware of ThingSpeak's wire format
│   ├── notifications/     Pluggable channel adapters (mock by default)
│   └── voice/              Pluggable VoiceProvider interface (mock NLU by default)
├── realtime/        Socket.IO — authenticated, per-elder-room real-time application events
├── jobs/            Background jobs: telemetry polling, escalation timers, medication reminders, device staleness
├── errors/          Normalized AppError taxonomy → consistent API error envelope
└── db/              Prisma client singleton
```

Key design decisions (see `docs/05`, `docs/10`, `docs/17` for the full rationale):

- **Resource-level authorization** (`src/services/access.service.ts`) — role checks alone are never
  sufficient; every elder-scoped request verifies the caller's actual relationship to that elder.
- **ThingSpeak isolation** — `heartRate`/`spo2`/`fallStatus`/`wifiRssi` are the only vocabulary the
  rest of the app uses; `field1..field4` never leaves `integrations/thingspeak/`.
- **Consent enforcement** — Trusted Contact access to Level 3 clinical data (vitals trends, medication
  adherence) is gated per-category by the `Consent` table; Level 1/2 info (emergencies, alert/fall
  history) is never consent-gated (docs/04 §4).
- **Emergency escalation** — a background job (`jobs/escalation.job.ts`) advances unacknowledged
  `EMERGENCY` alerts through Tier 2 (Caregiver) → Tier 3 (Trusted Contact) → Tier 4 marker
  (Emergency Services integration is out of MVP scope) using configurable timeouts.
- **Algorithm boundary** — the current hardware's 2.5G fall threshold is prototype behavior; the
  backend treats any `fallStatus: true` telemetry signal as a `FALL` emergency trigger, but contains
  no medical-risk or sensor-fusion logic. A real fall-detection/algorithm service can be swapped in
  behind the same `AlertService.createAlert` call without touching the frontend.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start with hot reload (`tsx watch`) |
| `npm run build` / `npm start` | Production build/run |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm test` | Vitest unit tests |
| `npm run prisma:migrate` | Apply schema migrations to your Neon database |
| `npm run prisma:studio` | Browse the database |

## Known Simplifications (MVP)

- Repository logic lives inside services rather than a separate repository layer, for MVP velocity;
  the routes → controllers → services → Prisma layering from docs/10 is preserved.
- Reports are generated on-demand from live data rather than cached/pre-aggregated.
- The voice NLU is a keyword-matching mock (`integrations/voice/voice.provider.ts`) behind a stable
  interface — a real speech-to-speech provider can be substituted once the algorithm team's contract
  is finalized (docs/15 §33).
- Emergency-service (Tier 4) dispatch is a timeline marker only; no external emergency-service
  integration exists yet (explicitly out of MVP scope per docs/14 §11).
# GCA-backend
