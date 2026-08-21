# GCA Frontend

A mobile-first, responsive, installable Progressive Web App for the Geriatric Care Assistant,
built with Next.js (App Router), TypeScript, and Tailwind CSS. Implements the four role-specific
experiences (Elder, Caregiver, Trusted Contact, Platform Administrator) defined in
[`../docs/11 Product Experience (UX) Design`](../docs) and
[`../docs/13 UI Specifications`](../docs).

## Requirements

- Node.js 20+
- The GCA backend running locally (or reachable) — see [`../backend/README.md`](../backend/README.md)

## Setup

```bash
npm install
cp .env.example .env.local
# Defaults point at http://localhost:4000 — adjust if your backend runs elsewhere
npm run dev   # http://localhost:3000
```

Log in with any of the seeded demo accounts (see backend README) to explore each role.

## Architecture

```
src/
├── app/                Next.js App Router pages, grouped by role: elder/, caregiver/, contact/, admin/
├── components/
│   ├── brand/            Original SVG brand mark/wordmark (Logo, LogoMark)
│   ├── ui/               Design-system primitives (Button, Card, Modal, Table, ...)
│   ├── layout/             Role-based navigation shell (Sidebar, BottomNav, Header, RoleShell)
│   └── domain/              Domain components (TelemetryCard, EmergencyCard, MedicationCard, ...)
├── lib/
│   ├── api/                 Typed REST client with automatic access-token refresh
│   ├── auth/                  AuthContext + token storage
│   ├── realtime/                Socket.IO client (application events only — never ThingSpeak)
│   ├── navigation.ts             Role → nav item mapping
│   └── severity.ts                 Central severity/status → color+icon+label mapping
├── hooks/               useFetch (loading/error/empty), useRealtimeEvent, useSpeech, useOwnElderId
└── types/api.ts          Shared types mirroring the backend API contract
```

### Design system

Colors, typography, spacing, and border radius are all defined as Tailwind tokens in
`tailwind.config.ts`, sourced from `docs/12 Design System` — components consume tokens rather than
arbitrary values. Emergency/severity states always render an icon **and** text alongside color
(never color alone), per docs/12 §2.7.

All iconography uses `lucide-react` — no emoji or unicode glyphs appear anywhere in the UI. Icon
choices per severity/status/dose/freshness are centralized in `src/lib/severity.ts` and per-role
navigation icons in `src/lib/navigation.ts`, so the same concept always renders the same icon.

### PWA

`public/manifest.webmanifest` + a hand-authored `public/sw.js` (network-first for navigation,
cache-first fallback for the app shell) make the app installable. No external PWA framework
dependency is used, keeping the service worker's behavior easy to audit.

### Real-time vs near-real-time

The UI is deliberately explicit about the distinction the docs require: wearable telemetry
(heart rate, SpO₂, fall status, Wi-Fi RSSI) is **near-real-time** (~20s, shown with an explicit
"Updated Xs ago" / stale warning), while application events (alerts, notifications, device status)
arrive over WebSocket in real time via `useRealtimeEvent`.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build/run |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | `next lint` |
| `npm test` | Vitest + Testing Library |

## Security

- No secrets, database credentials, or ThingSpeak keys ever appear in frontend code —
  `NEXT_PUBLIC_*` variables are limited to the backend's public API/WebSocket URLs.
- The backend remains the sole authority on authorization; client-side role routing
  (`RoleShell`) is a UX convenience only, not a security boundary.
# GCA-frontend
