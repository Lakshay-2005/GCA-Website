# GCA UI/UX Redesign Plan (draft for approval)

Status: **proposal, nothing built yet.** Data layer (API client, auth, realtime hooks, types) stays; it works and is tested. The **UI layer** (shell, components, pages, motion, typography) is rebuilt from scratch.

---

## 1. What is wrong today (honest diagnosis)

| # | Problem | Where you see it |
|---|---------|------------------|
| 1 | Every role uses the same "admin template" shell: sidebar + one centred column. On a laptop the elder home is a 620px column of stacked cards with empty space around it, which is why it reads as "logs and info in the middle". | `RoleShell.tsx`, `elder/page.tsx` (`max-w-5xl`, 2-col grid only from `lg`) |
| 2 | On mobile it is a shrunk website, not an app: logo header + a separate "Live updates on" strip + page title inside the scroll, cards inside a page, no large-title header, no transitions, no sheets. | `local-only/qa/elder_elder_390.png` |
| 3 | Caregiver dashboard leads with five KPI tiles that are mostly `0`, then a raw list of repeated "Possible fall / SOS · Resolved" rows. It's an event log, not a to-do list. Part of this is noisy QA demo data, but the UI also has no grouping or collapsing. | `caregiver_caregiver_1440.png` |
| 4 | No motion system: no press feedback, no enter/exit, no shared transitions, and a spinner for every load. | all |
| 5 | Typography isn't intentional. `Inter` is declared in CSS but never loaded, so it falls back to Segoe UI. There is one type scale for an 80-year-old and an admin. | `globals.css`, `layout.tsx` |
| 6 | Caregivers and admins are forced into dark mode, while everyone else gets light, regardless of the device's preference. | `RoleShell.tsx` `ROLE_THEME` |
| 7 | Possible bottom-nav overlap in the phone screenshot. **Likely a full-page-screenshot artifact** (`position: fixed`); will be re-checked with a viewport screenshot in Phase 0 before treating it as a bug. | `elder_elder_390.png` |

## 2. Research findings

### 2a. Open-source projects on GitHub
I'll be blunt: the GitHub elder-care / caregiver repos are student or hackathon projects (e.g. [care-of-u](https://github.com/LucaArgentieri/care-of-u), [dot](https://github.com/Wenjix/dot), [RxMinder](https://github.com/Kaitlyn-Folsom/RxMinder), [Pill-Box](https://github.com/ggfalloon/Pill-Box)), and none is a design worth copying. The serious open-source references are health systems built by professional teams:

- **NHS.UK frontend / NHS design system**: built from GOV.UK, then accessibility-audited and usability-tested with the public, including older users. It's the reference for plain language, big tap targets, and "one thing per page" for low-confidence users. ([GDS blog](https://gds.blog.gov.uk/2019/06/04/guest-post-adapting-the-gov-uk-design-system-for-the-nhs/))
- **OpenMRS O3** (Carbon design system): the patient chart is the hub, and actions open in a **workspace on the right on desktop, or a drawer over the screen on small screens**. This is exactly the desktop/mobile split we need for the caregiver view. ([What is O3](https://openmrs.atlassian.net/wiki/spaces/docs/pages/172359738/What+is+O3), [Workspaces](https://openmrs.atlassian.net/wiki/spaces/docs/pages/150930358/Workspaces))
- **Medplum**: open-source React healthcare components built on Mantine, useful for vitals/timeline component patterns. ([docs](https://medplum.com/docs/react))
- **Apple Health Medications** (not open source, but the best-tested dose pattern): every dose is **Taken / Skipped / snooze 10 min**, with a 28-day adherence history. ([Apple support](https://support.apple.com/en-la/105064), [WWDC25](https://developer.apple.com/videos/play/wwdc2025/321/))
- **Apple Watch fall detection**: after a detected fall, the user gets a countdown with "I'm OK" / "I did not fall" before anyone is alerted, which cuts false alarms at the source. ([Apple support](https://support.apple.com/en-lb/guide/watch/apd34c409704), [AppleInsider](https://appleinsider.com/articles/24/06/16/steven-spielberg-rattled-by-false-hard-fall-apple-watch-warning))

### 2b. Problems users report in this kind of software
**Older adults (elder app)**
- The 2023 JMIR systematic review (40 usability-tested studies, 27 guidelines) found the two most important rules are **"Simplify"** and **"Increase the size and distance between interactive controls."** Help/training, navigation, cognitive load and *textual* clarity are under-served. ([JMIR mHealth 2023](https://mhealth.jmir.org/2023/1/e43186))
- Medication apps fail older users through: no clear Home screen, hidden functions, small buttons, light-grey-on-white text, inconsistent back/submit, unclear *whose* medicines you're looking for, no way to record a missed dose, unreliable reminders. ([PMC5694345](https://pmc.ncbi.nlm.nih.gov/articles/PMC5694345/))
- Older adults rated **simple, linear** medication apps best, and three of four app makers had never tested with older adults. ([Grindrod et al., JMIR 2014](https://mhealth.jmir.org/2014/1/e11))
- Body text below 16px is a known failure; 18–20px is recommended for primary content. Targets should go 20–100% beyond platform minimums. ([UX Planet](https://uxplanet.org/ux-study-designing-for-older-people-6c67575d9c2f), [uxdesign.cc](https://uxdesign.cc/a-guide-to-interface-design-for-older-adults-31109468d46d))

**Caregivers / family (caregiver & trusted-contact app)**
- **Alarm fatigue is the #1 failure** of fall-detection systems: one hospital pilot logged 800+ false alarms in 267 nights, and nurses found it burdensome. ([UHN](https://www.uhn.ca/corporate/News/Pages/Lessons_learned_in_the_real_world.aspx)) Another app saw 82 false alarms that ate staff time. ([CABHI](https://cabhi.com/?p=19633)) Too many alerts that turn out to be irrelevant erode trust. ([PMC12608296](https://pmc.ncbi.nlm.nih.gov/articles/PMC12608296))
- Family caregivers value monitoring as a **"security blanket"**: the core need is *reassurance at a glance*, not data. ([UMN](https://experts.umn.edu/en/publications/its-like-a-cyber-security-blanket-the-utility-of-remote-activity-/))
- Monitoring changes the elder's sense of independence and privacy, and parents and adult children disagree about what is shared. The elder must *see* what is shared and with whom. ([Northumbria](https://researchportal.northumbria.ac.uk/en/publications/making-family-care-work-dependence-privacy-and-remote-home-monito/), [UW](https://digital.lib.washington.edu/researchworks/items/9f827726-d4ad-49ea-b5b9-81c6f5133d26))

**Mobile web that should feel native**
- Use `viewport-fit=cover` + `env(safe-area-inset-*)`, `overscroll-behavior` so pull-to-refresh doesn't hijack scroll, tab-style navigation, no website footers, big hit targets, and View Transitions used sparingly. ([MS Edge PWA best practices](https://learn.microsoft.com/microsoft-edge/progressive-web-apps-chromium/how-to/best-practices), [PWABuilder](https://blog.pwabuilder.com/posts/mimic-native-transitions-in-your-progressive-web-app/))

### 2c. Principles we will design to
1. **Answer one question per screen.** Elder: "Am I OK, and what do I do now?" Caregiver: "Who needs me right now?" Contact: "Is Dad OK?"
2. **Action first, history second.** Resolved items collapse; repeated alerts group ("Possible fall ×3 today").
3. **Never say "all clear" without fresh data.** (Already a rule; keep it.)
4. **Elder: big, few, linear.** 20px body, 56px targets, max 4 tabs, no hidden gestures (no swipe-only or long-press-only actions).
5. **Phone = app, laptop = workspace.** Separate layouts, not one layout stretched.
6. **Motion explains, never decorates.** Fast (150–250ms), interruptible, reduced-motion respected, calm for elders.
7. **Show who sees what.** Elder sees exactly who gets alerted and what they can see.

## 3. Backend reality check (what the UI may promise)

| Interaction | Status |
|---|---|
| Dose "Taken" (`POST /medications/:id/confirm`) | ✅ API supports it |
| Dose statuses UPCOMING / DUE / TAKEN / DELAYED / MISSED | ✅ API supports it |
| Dose **Skip** / **Snooze 10 min** (Apple pattern) | ❌ needs backend change (no skip/snooze route or status). Shown only if you approve that backend work. |
| SOS (`POST /emergencies/sos`), escalate | ✅ API supports it |
| Caregiver / contact acknowledge, caregiver resolve, false-positive | ✅ API supports it |
| Elder **"I'm OK" to cancel a detected fall** before escalation | ❌ needs backend change (no elder cancel route; `CANCELLED` status exists but nothing sets it from the elder side) |
| Alert grouping / collapsing resolved | ✅ frontend-only (group by type + elder + day) |
| Today's adherence per elder ("2 of 3 taken") | ✅ derivable from dashboard doses |
| Vitals history sparkline | ✅ `/elders/:id/vitals/history` |
| Cancel a reminder | ✅ `/reminders/:id/cancel` |

## 4. The design

### 4a. Foundation (shared)
- **Typography** (self-hosted via `next/font/local`, no external requests, so it stays compatible with the strict CSP):
  - Elder & trusted contact: **Atkinson Hyperlegible Next** (Braille Institute 2025, designed for low vision, OFL licence; files from `@fontsource-variable`). Body 20px, small text never below 17px.
  - Caregiver & admin: **Inter** (actually loaded this time). Body 15px, tabular numbers for vitals.
- **Colour**: warm neutrals instead of clinical blue-grey for elders. Status colour always paired with an icon + word, never colour alone. Light/dark follows the device for **all** roles (caregiver no longer forced dark), with a manual toggle in Profile.
- **Sizing**: elder targets ≥ 56px with ≥ 12px gaps; staff ≥ 44px.
- **Breakpoints**: `<640` phone app shell · `640–1023` tablet (bottom tabs, wider content) · `≥1024` desktop workspace · `≥1440` panes get wider, content never stretches into thin lines.
- **Libraries** (pending your OK): `motion` (animation), `@radix-ui/*` primitives (accessible dialog/tabs/popover/toggle), `vaul` (native-feeling bottom sheets on phone), `sonner` (toasts with undo), `@fontsource-variable/atkinson-hyperlegible-next`.
- **Motion system**:
  - Buttons: press scale 0.97 + colour shift, 120ms; never animate layout on press.
  - Lists: new items fade + slide 8px; acknowledged/resolved items collapse height, 200ms ease-out.
  - Sheets/drawers: spring, drag-to-dismiss on phone (with a visible close button too).
  - Page changes: cross-fade 150ms between tabs; push/slide only for drill-in (list → detail) on phone.
  - Loading: skeletons that match the final layout; no full-page spinners after the first load.
  - Emergency: one slow pulse ring on the status icon. No shaking, no flashing.
  - `prefers-reduced-motion`: all of the above become instant fades.
- **Phone app shell**: large title that shrinks into the header on scroll, bottom tab bar with safe-area padding and haptic-style press state, connection status as a small dot in the header (not its own strip), `overscroll-behavior: none`, `viewport-fit=cover`, role-coloured `theme-color`.

### 4b. Elder

**Tabs (4):** Today · Medicine · Health · Help. Voice becomes a mic button in the Today header (it's an input method, not a place). Settings/consent/profile sit behind the avatar.

**Today, laptop (1440):** a dashboard you can read from across the room, using the full width.
```
┌──────────┬─────────────────────────────────────────────────────────────────────────┐
│  GCA     │  Good evening, Devendra                         Tue 27 Oct   🎤  (DM)  │
│          ├───────────────────────────────────────────────┬─────────────────────────┤
│ ● Today  │  ┌─────────────────────────────────────────┐  │  NEED HELP?             │
│ ○ Medicine│ │ ✅  You're OK                            │  │  ┌───────────────────┐  │
│ ○ Health │  │  Watch is working · checked 8 s ago       │  │  │   GET HELP NOW    │  │
│ ○ Help   │  └─────────────────────────────────────────┘  │  └───────────────────┘  │
│          │                                               │  Who gets alerted:      │
│          │  NEXT UP                                      │  ① Kavita (caregiver)   │
│          │  ┌─────────────────────────────────────────┐  │     right away          │
│          │  │ 💊 Amlodipine 5 mg      due 8:00 PM      │  │  ② Aarav (family)       │
│          │  │ [        I took it         ]             │  │     if no reply in 1 min│
│          │  └─────────────────────────────────────────┘  │  GCA doesn't call an    │
│          │                                               │  ambulance. Dial 112.   │
│          │  TODAY                       2 of 3 done ●●○  ├─────────────────────────┤
│          │  6:28 PM  Amlodipine   ✓ taken 6:49          │  RIGHT NOW              │
│          │  8:00 PM  Amlodipine   ◷ upcoming            │  ♥ 72  bpm   normal      │
│          │  9:30 PM  Metformin    ◷ upcoming            │  O₂ 96 %     normal      │
│ (DM) ⚙   │                                               │  ▁▂▃▂▂▃ last 6 h         │
└──────────┴───────────────────────────────────────────────┴─────────────────────────┘
```

**Today, phone (390):** feels like an app.
```
┌──────────────────────────────┐
│ ●              🎤   (DM)     │ ← status dot + voice + avatar
│ Good evening,                │
│ Devendra                     │ ← large title, shrinks on scroll
│ ┌──────────────────────────┐ │
│ │ ✅ You're OK             │ │
│ │ Watch working · 8 s ago  │ │
│ └──────────────────────────┘ │
│ NEXT UP                      │
│ ┌──────────────────────────┐ │
│ │ 💊 Amlodipine 5 mg       │ │
│ │ due 8:00 PM              │ │
│ │ [     I took it      ]   │ │ ← 56px
│ └──────────────────────────┘ │
│ ♥ 72 bpm      O₂ 96 %        │
│ Today  ●●○  2 of 3 done   ›  │
│                              │
│ [  🆘  GET HELP NOW       ]  │ ← always on Today, above tabs
├──────────────────────────────┤
│  ⌂Today  💊Medicine ♥Health ?Help │
└──────────────────────────────┘
```
- An emergency replaces the "You're OK" card with a red card: "Kavita has been told · waiting for reply 0:42", live.
- **SOS** stays **tap → confirm** (no hold or swipe, per the research). The confirm is a full-screen sheet with two huge buttons, "Yes, send help" / "Cancel", and a short line saying who will be told.
- "I took it" gives instant feedback (check animation + **Undo** toast for 5s) instead of a dialog.
- **Medicine:** one card per dose, grouped Morning / Afternoon / Evening (time-of-day language, not just clock times), with history below.
- **Health:** two big tiles with a word verdict ("Normal for you"), a freshness line, a 24h/7-day chart, and an "Is this real data?" explanation for simulated readings.
- **Help:** contacts with photo/initials, the exact escalation steps, the SOS button, and "What can my family see?" (the consent screen, made understandable).

### 4c. Caregiver: triage inbox, like email or Linear

**Laptop (1440):** three panes (OpenMRS workspace pattern).
```
┌──┬─────────────────────────────┬─────────────────────────────────────────────────┐
│≡ │ NEEDS YOU (1)               │  Possible fall · Devendra Mehta                 │
│⌂ │ ┌─────────────────────────┐ │  Detected 7:19 PM · waiting for you · 0:15      │
│👥│ │🔴 Possible fall    0:15 │◀│  [ ✓ Acknowledge  A ]  [ Resolve R ]  [ False alarm ]
│🔔│ │ Devendra · 7:19 PM      │ │ ───────────────────────────────────────────────│
│📄│ └─────────────────────────┘ │  Vitals at the time   ♥ 74   O₂ 97   ▁▃▅▃▂      │
│⚙ │ PEOPLE                      │  Timeline                                       │
│  │  Devendra   ● online  2/3💊 │   7:19:02 Fall detected by wearable             │
│  │  ...                        │   7:19:03 Kavita notified (app)                  │
│  │ EARLIER TODAY ▸ 8 resolved  │   7:20:03 → Aarav if no ack                      │
│  │  (collapsed, grouped)       │  Contact Devendra: 📞 call   Notes: [        ]  │
└──┴─────────────────────────────┴─────────────────────────────────────────────────┘
```
- Queue sorted by urgency, with a live countdown to escalation. Repeats are grouped, resolved items collapsed. **Alert-fatigue rules:** sound/vibration only for emergency; info-level items never interrupt.
- Keyboard: `J/K` move, `A` acknowledge, `R` resolve, `Esc` close.
- Selecting an elder in People shows their overview in the right pane (status sentence, vitals chart, today's doses, devices).
- The KPI tiles go. A one-line summary replaces them: "1 needs you · 1 elder · all wearables online".

**Phone (390):** tabs Now · People · Activity · More. Alert detail opens full-screen with a **sticky action bar at the bottom** (thumb reach). No swipe-to-acknowledge, because safety actions should be deliberate.

### 4d. Trusted contact: the simplest app
**Phone:** one card: "Devendra is OK · checked 8 s ago". When an escalated alert reaches them, a **full-screen takeover**:
```
┌──────────────────────────────┐
│      🔴                       │
│  Devendra may have fallen    │
│  7:19 PM · Kavita hasn't     │
│  replied in 1 min            │
│                              │
│ [   I'm on it  (acknowledge) ]│
│ [   📞 Call Devendra        ]│
│ [   📞 Call Kavita          ]│
│                              │
│  Resolving stays with the    │
│  caregiver.                  │
└──────────────────────────────┘
```
On a laptop the same content is centred in a max-width 720px column. That's correct here because it's a single-purpose screen, with history beside it.

### 4e. Admin
Desktop-first data console: dense tables with sticky headers, a filter bar, a `⌘K` command palette, and side-panel detail (same workspace pattern as the caregiver view). On phone it's readable and usable, but not optimised.

### 4f. Auth pages
Login becomes a split screen on desktop (brand panel + form) and a clean single column on phone, with large fields, show/hide password, a clear error explanation, and no layout jump when the error appears.

## 5. Build plan: one screen at a time, with your sign-off

Automated checks proved the last version *worked*. They can't tell us whether it *looks right*, and that's your call. So every phase ends with **screenshots at 1440 and 390 shown to you, and nothing moves on without your OK.**

| Phase | Scope | Gate |
|---|---|---|
| **0. Foundation** | Fonts, tokens (light/dark), motion primitives, new phone shell + desktop shell, Button/Card/Sheet/Toast. Re-verify the bottom-nav overlap with a viewport screenshot. | Screenshot of the empty shells, phone + laptop |
| **1. Elder Today only** | The single screen above, both widths, real data, all states (OK / attention / emergency / offline / no device). | **You approve the look before anything else is built.** |
| 2. Rest of elder | Medicine, Health, Help/SOS, voice, consent | Screenshots |
| 3. Caregiver | Inbox, detail pane, People, elder overview, phone tabs | Screenshots |
| 4. Trusted contact | Status + takeover | Screenshots |
| 5. Admin + login | Console, command palette, auth pages | Screenshots |
| 6. QA | Playwright screenshots, axe accessibility scan, reduced-motion pass, test on your real phone over LAN | Report |

Every phase also updates `e2e/workflows.mjs` and `visual-audit.mjs` so the click-through checks keep working.

**Small separate task:** clear the dozens of QA-generated fall/SOS alerts from the Neon demo data, so the demo doesn't look like a log dump. (The UI grouping fixes it either way.)

## 6. Decisions needed from you
1. **Caregiver theme:** follow the device (light/dark) with a toggle (recommended), or keep caregivers always dark?
2. **New dependencies OK?** `motion`, `@radix-ui/*`, `vaul`, `sonner`, Atkinson Hyperlegible Next font.
3. **Backend additions:** add dose **Skip/Snooze** and elder **"I'm OK" cancel** for falls (recommended, since this is the main alarm-fatigue fix), or keep the UI to what the API does today?
4. **Order:** elder first (recommended), or caregiver first because it's what examiners will demo?
