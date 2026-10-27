# UI system and route map

## Visual system
- **Tokens.**
  - Typography, spacing, radii and shadows are defined in `frontend/tailwind.config.ts`.
  - Neutrals, surfaces and status tints are CSS variables in `frontend/src/app/globals.css`, with lighter status text in dark mode to keep WCAG AA contrast.
- **Themes.** `RoleShell` sets `data-theme` on `<html>`:
  - Caregiver and Admin use a **dark** operational console with dark chrome.
  - Elder and Trusted contact use a **light**, calm interface with a light sidebar.
  - Portalled dialogs inherit the theme.
- **Navigation.**
  - Sidebar from 1024 px (`lg`).
  - Phones and tablets use a header, a realtime status strip and a bottom navigation bar.
  - Role home items match only exactly; other items also match their sub-pages.
- **Shared components:**
  - `PageHeader` (title, context, back link, actions);
  - `AlertQueue` (prioritised alerts with inline acknowledge and live deadline);
  - `DoseList` (time-ordered doses, with "I took it" only when the backend accepts it);
  - `TelemetryCard` (freshness and simulated badges, "Not available" for missing values);
  - `EscalationPanel` / `DeliveryList` / `AlertTimeline`;
  - `ConsentManager` (only enforced consent categories);
  - `RealtimeIndicator`.
- **Wording.**
  - `lib/labels.ts` maps every enum to plain language and builds the "what is happening now" sentence for an alert from recorded timestamps.
  - Times show as `Today 8:00 PM`, `Tomorrow 8:00 AM`, and so on.
- **Honesty rules:**
  - no "all clear" when the wearable is missing, silent, stale or offline;
  - simulated data and SMS are always labelled;
  - "accepted" is never shown as "delivered";
  - emergency services are never claimed to have been contacted;
  - acknowledging is always distinguished from resolving.
- **Accessibility:**
  - 44 px minimum touch targets (56 px for elder actions);
  - visible focus rings; skip link; `aria-live` on status changes;
  - labelled form controls; no hover-only actions;
  - reduced-motion handling in `globals.css`.

## Routes

| Route | Role | Purpose / key actions | Backend |
|---|---|---|---|
| `/login`, `/register`, `/forgot-password`, `/reset-password` | public | Sign in (redirects by role), register (no admin self-registration), reset via a token | `/auth/*` |
| `/elder` | Elder | Status banner, today's doses ("I took it"), latest readings, help panel | `/elders/:id/dashboard`, `/medications/:id/confirm` |
| `/elder/health` | Elder | Latest reading with freshness, recent readings list | `/vitals/latest`, `/vitals/history` |
| `/elder/medications` | Elder | Schedules, dose list, confirm | `/elders/:id/medications` |
| `/elder/emergency` | Elder | Two-step SOS, live state of the request, message the caregiver | `/emergencies/sos`, `/elders/:id/emergency` |
| `/elder/voice` | Elder | Voice (browser speech) or typed questions; reminders list/create/cancel | `/voice/process`, `/reminders` |
| `/elder/profile` | Elder | Name, voice language, what trusted contacts can see | `/users/me`, `/elders/:id/access` |
| `/caregiver` | Caregiver | Needs-action queue (acknowledge inline), stats, roster, recent activity | `/caregiver/dashboard`, `/alerts?open=true` |
| `/caregiver/alerts`, `/caregiver/alerts/:id` | Caregiver | Inbox (open / all / resolved / false alarms); detail with acknowledge, notify contacts, resolve, false positive, escalation, SMS delivery, timeline | `/alerts/*`, `/emergencies/:id/escalate` |
| `/caregiver/elders`, `/caregiver/elders/:id` | Caregiver | Roster; per-elder open alerts, today's doses, latest reading, section links | `/elders/*` |
| `…/:id/monitoring` | Caregiver | Source status, HR/SpO₂ trend from stored readings, readings table | `/vitals/*`, `/telemetry/status` |
| `…/:id/medications`, `…/medications/:mid` | Caregiver | Add/edit/disable medicines; history and adherence | `/medications/*` |
| `…/:id/profile` | Caregiver | Details, timezone, trusted contacts, consent | `/elders/:id`, `/trusted-contacts`, `/access` |
| `/caregiver/devices`, `/caregiver/devices/:id` | Caregiver | Register, assign (numeric channel, write-only read key), poll health, simulate (mock only) | `/devices/*` |
| `/caregiver/reports` | Caregiver | Generate and open reports | `/elders/:id/reports`, `/reports/:id` |
| `/contact`, `/contact/alerts/:id` | Trusted contact | Per-elder emergency state and next action; acknowledge (never resolve), message the caregiver, own SMS status | `/trusted-contact/dashboard`, `/alerts/*` |
| `/contact/reports` | Trusted contact | Consent-scoped report types | `/elders/:id/reports` |
| `/admin` | Admin | Live system health: database, telemetry, SMS configuration and deliveries, job heartbeats | `/admin/system-health` |
| `/admin/users`, `/admin/relationships`, `/admin/devices` | Admin | Accounts; link caregivers and deactivate links; register/assign devices | `/admin/*` |
| `/admin/configuration`, `/admin/audit-logs` | Admin | Effective non-secret configuration; audit trail | `/admin/configuration`, `/audit-logs` |
| `*/notifications`, `*/profile` | all | Inbox (mark read); profile | `/notifications`, `/users/me` |
| unknown routes | — | Branded 404; route errors use a retry boundary | — |

## Browser QA
- `npm run qa:visual` (in `frontend/`) logs in through the UI as each demo role and visits every route at the chosen widths (`--widths=320,360,390,430,768,1024,1280,1440,1920`). It saves screenshots and `report.json` to `local-only/qa/` and flags horizontal overflow, unnamed controls, console errors and 5xx responses.
- `npm run qa:workflows` clicks through: login error, role routing, caregiver acknowledge, trusted-contact acknowledge, caregiver resolve, elder dose confirmation, two-step SOS, admin device registration, and admin refusal of clinical pages.
- Both need the backend on `:4000` (mock telemetry and SMS, a **development** database seeded with the demo household) and the frontend on `:3000`. Credentials come from `local-only/demo-seed.env`.
