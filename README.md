# Geriatric Care Assistant (GCA)

A privacy-first elderly monitoring platform that enables caregivers and family members to monitor
elders using wearable-device telemetry, emergency alerts, notification escalation, and bilingual
(English/Hindi) voice interaction — while protecting user privacy.

This repository contains the full software platform: a mobile-first Progressive Web App frontend
and a modular Node.js/Express backend, built against the architecture and product specifications in
[`docs/`](./docs).

## Project Structure

```
Website-GCA/
├── docs/        Architecture Bible — source of truth for product, API, DB, security, hardware
├── frontend/    Next.js (App Router) + TypeScript + Tailwind CSS PWA
└── backend/     Node.js + Express + TypeScript + Prisma + PostgreSQL (Neon) REST API
```

Each has its own README with setup instructions: [`frontend/README.md`](./frontend/README.md),
[`backend/README.md`](./backend/README.md).

## Architecture at a Glance

```
Elder / Caregiver / Trusted Contact / Platform Administrator
                        │
                Frontend (Next.js PWA)
                        │  REST + WebSocket
                        ▼
                Backend (Express API)
          ┌─────────────┼─────────────┐
          ▼             ▼             ▼
     PostgreSQL     WebSocket    ThingSpeak Adapter
      (Neon)      (Socket.IO)          │
                                        ▼
                              ESP8266 Wearable Prototype
                        (MPU6500, MAX30100/30102, SIM900A)
```

- **Database**: PostgreSQL, hosted on [Neon](https://neon.tech). No local PostgreSQL install and no
  Docker are required — see `backend/.env.example` for the `DATABASE_URL` format.
- **Hardware telemetry**: the current ESP8266 prototype uploads heart rate, SpO₂, fall status, and
  Wi-Fi RSSI to ThingSpeak approximately every 20 seconds (near-real-time, not continuous streaming).
  The backend polls ThingSpeak through a dedicated adapter and normalizes the data — the frontend
  never talks to ThingSpeak directly, and never sees ThingSpeak field numbers.
- **Real-time application events** (alert creation/acknowledgement/escalation/resolution,
  notifications, device status) are delivered over WebSocket, independent of the ~20s telemetry cadence.
- **Voice**: a pluggable `VoiceProvider` interface on the backend, with the browser's Web Speech API
  used for in-browser speech capture/playback. All voice intents route through the same
  authenticated backend services as the rest of the app — voice never bypasses authorization.

## Getting Started

1. Read [`docs/`](./docs) — it is the source of truth for every product, API, and security decision.
2. Set up the backend: [`backend/README.md`](./backend/README.md) (requires a Neon PostgreSQL
   connection string).
3. Set up the frontend: [`frontend/README.md`](./frontend/README.md).
4. See [`IMPLEMENTATION_STATUS.md`](./IMPLEMENTATION_STATUS.md) for what is implemented today versus
   what remains for future phases (algorithm integration, production voice provider, final hardware
   escalation alignment).

## Security

- Secrets (database credentials, JWT signing secrets, ThingSpeak keys) live only in
  backend environment variables — never in frontend code or git history.
- `.env.example` files document every required variable; real `.env` files are gitignored.
- The backend is the sole authority for authentication, authorization, consent, and alert
  escalation — the frontend never independently enforces security decisions.

## Team

- Prabhjot Singh (102303234)
- Lakshay Mittal (102303910)
- Anika Soni (102303912)
- Rajdeep Singh Arora (102313002)
- Ujjwal Kumar Azad (102317227)
