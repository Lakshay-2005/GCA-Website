# UI system and route map

## Visual system
- **Tokens.**
  - Typography, spacing, radii and shadows are defined in `frontend/tailwind.config.ts`.
  - Neutrals, surfaces and status tints are CSS variables in `frontend/src/app/globals.css`, with lighter status text in dark mode to keep WCAG AA contrast.
- **Themes.** Every role follows the viewer's choice of Light, Dark or Auto (device setting), stored per browser (`lib/theme.tsx`, applied before first paint to avoid a flash). The switch is in the sidebar, the phone header and every Profile page.
- **Brand.** The Sahaay brand kit: cream paper, blush rose (primary), sage (okay states), teal (care), peach (attention), alert red for emergencies only. Tokens live in `globals.css` under semantic names (`primary`, `success`, `info`, `warning`, `emergency`), so dark mode switches without rework. The `leaf-frame` utility is the signature image frame; gouache objects are in `public/illustrations/` and drawn with `components/brand/Illustration.tsx` (`Illustration`, `LeafFrame`, `BlushRibbons`); `EmptyState` and `PageHeader` take an optional illustration.
- **Typefaces** (self-hosted with `next/font/local`, so no third-party requests under the CSP): Fraunces for headlines and big numbers, Nunito Sans for everything else, in every role.
- **Navigation.**
  - Laptops (≥1024 px): sidebar with a sliding active indicator, live-update status, appearance switch and account card.
  - Phones and tablets: app shell with a solid paper top bar (live-status dot, appearance, notifications, profile) and a floating tab bar clear of the home indicator.
  - Elder tabs: Today, Medicine, Health, Help (voice is the "Talk" button on Today).
  - Caregiver and Admin: ⌘K / Ctrl+K quick navigation.
- **Motion** (`motion` library, honours "reduce motion"): page fade-in, staggered card entrances, sliding nav indicators, spring sheets, list items that collapse on acknowledge, press feedback (`.pressable`), shimmer skeletons, a calm pulse ring for emergencies.
- **Shared components:**
  - `PageHeader` (title, context, back link, actions);
  - `AlertQueue` (prioritised alerts with inline acknowledge and live deadline);
  - `DoseList` / `DoseActionsBar` (time-ordered doses; "I took it", snooze 10 min and skip only when the backend accepts them);
  - `VitalTiles` / `TelemetryCard` (freshness and simulated labels, "Not available" for missing values, plain range words only for current readings);
  - `ElderEmergencyHero` (who has been told, countdown to the next escalation step, two-tap "I'm OK");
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
  - 44 px minimum touch targets (56–76 px for elder actions); 20 px elder body text;
  - no gesture-only actions (SOS is tap → confirm, not hold or swipe);
  - visible focus rings; skip link; `aria-live` on status changes;
  - labelled form controls; no hover-only actions;
  - reduced-motion handling in `globals.css`.

## Routes

| Route | Role | Purpose / key actions | Backend |
|---|---|---|---|
| `/login`, `/register`, `/forgot-password`, `/reset-password` | public | Sign in (redirects by role), register (no admin self-registration), reset via a token | `/auth/*` |
| `/elder` | Elder | Today: status, emergency with "I'm OK", next dose (taken / snooze / skip), today's doses, who gets told, live readings | `/elders/:id/dashboard`, `/elders/:id/trusted-contacts`, `/medications/:id/{confirm,snooze,skip}`, `/alerts/:id/cancel` |
| `/elder/health` | Elder | Latest reading with freshness, recent readings list | `/vitals/latest`, `/vitals/history` |
| `/elder/medications` | Elder | Today's doses grouped Morning / Afternoon / Evening / Night with taken, snooze, skip; all schedules | `/elders/:id/medications`, `/medications/:id/{confirm,snooze,skip}` |
| `/elder/emergency` | Elder | Tap → confirm SOS, live state with "I'm OK" cancel, message the caregiver | `/emergencies/sos`, `/elders/:id/emergency`, `/alerts/:id/cancel` |
| `/elder/voice` | Elder | Voice (browser speech) or typed questions; reminders list/create/cancel | `/voice/process`, `/reminders` |
| `/elder/profile` | Elder | Name, voice language, what trusted contacts can see | `/users/me`, `/elders/:id/access` |
| `/caregiver` | Caregiver | "Now" triage: open alerts with escalation countdown and inline acknowledge; on wide screens a detail pane (acknowledge / resolve / false alarm, timeline) with J/K/A keys; people; earlier activity grouped and folded | `/caregiver/dashboard`, `/alerts?open=true`, `/alerts/:id/*` |
| `/caregiver/alerts`, `/caregiver/alerts/:id` | Caregiver | Inbox (open / all / resolved / false alarms); detail with acknowledge, notify contacts, resolve, false positive, escalation, SMS delivery, timeline | `/alerts/*`, `/emergencies/:id/escalate` |
| `/caregiver/elders`, `/caregiver/elders/:id` | Caregiver | Roster; per-elder open alerts, today's doses, latest reading, section links | `/elders/*` |
| `…/:id/monitoring` | Caregiver | Source status, HR/SpO₂ trend from stored readings, readings table | `/vitals/*`, `/telemetry/status` |
| `…/:id/medications`, `…/medications/:mid` | Caregiver | Add/edit/disable medicines; history and adherence | `/medications/*` |
| `…/:id/profile` | Caregiver | Details, timezone, trusted contacts, consent | `/elders/:id`, `/trusted-contacts`, `/access` |
| `/caregiver/devices`, `/caregiver/devices/:id` | Caregiver | Register, assign (numeric channel, write-only read key), poll health, simulate (mock only) | `/devices/*` |
| `/caregiver/reports` | Caregiver | Generate and open reports | `/elders/:id/reports`, `/reports/:id` |
| `/contact`, `/contact/alerts/:id` | Trusted contact | Per-person card ("Nothing needs you" or the open emergency); an escalated, unanswered emergency takes over the screen with "I'm on it" (acknowledge, never resolve) and message the caregiver | `/trusted-contact/dashboard`, `/alerts/*` |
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
