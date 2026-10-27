# GCA frontend

Next.js 14 (App Router) PWA for the four GCA roles. Part of the GCA monorepo: see the [root README](../README.md) and [docs/](../docs/README.md).

```bash
cp .env.example .env.local   # NEXT_PUBLIC_API_BASE_URL / NEXT_PUBLIC_WS_URL (public values only)
npm ci
npm run dev                  # http://localhost:3000 (backend on :4000)
```

Deployment: Vercel project with **Root Directory `frontend`** ([docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md)).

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
│   ├── auth/                  AuthContext + token storage (access token in memory, rotating refresh token)
│   ├── realtime/                Socket.IO client (application events only — never ThingSpeak)
│   ├── navigation.ts             Role → nav item mapping
│   └── severity.ts                 Central severity/status → color+icon+label mapping
├── hooks/               useFetch (loading/error/empty), useRealtimeEvent, useSpeech, useOwnElderId
└── types/api.ts          Shared types mirroring the backend API contract
```

### Design system

Colors, typography, spacing, and border radius are defined as Tailwind tokens in
`tailwind.config.ts` (origin: `docs/archive/design-specs/12 Design System`). Neutrals, surfaces and
status tints are CSS variables in `src/app/globals.css`, so `RoleShell` can switch the caregiver and
admin workspaces to a dark console (`data-theme="dark"` on `<html>`) while elder and trusted-contact
screens stay light, using the same components. Emergency/severity states always render an icon **and** text alongside color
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
