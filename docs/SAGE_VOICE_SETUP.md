# Sage voice: complete setup and integration

This implementation is written for `Lakshay-2005/GCA-Website` at main commit `5f955e0112d00b3ab23eaa07f4ab1454bf458a4b`. It adds voice to the existing Next.js frontend and Express/Prisma backend. It does not require an Atoms agent, a phone number, a new frontend project, or a new database.

## 1. What you are installing

- Smallest **Pulse multilingual STT**, called with short WAV recordings over HTTP.
- **Gemini 3.5 Flash-Lite**, configurable through `GEMINI_MODEL`, for conversation and structured action proposals.
- Smallest **Lightning v3.1 Pro TTS**, with a configurable Pro voice.
- The existing GCA backend services for readings, medicines, reminders, caregiver requests and alerts.
- Elder-owned settings: Hindi/English, speaking speed, invited conversation, scheduled check-ins, reminders only, quiet hours, and opt-in companion memory.
- A conversation screen with typed input, visible microphone state, manual/automatic end-of-turn, optional continued conversation, stop/interrupt controls, local replay, and clear confirmations.
- Personal one-off and daily/weekly reminders, scheduled check-in invitations, spoken in-app reminders when explicitly enabled, and privacy/usage controls.

This is turn-based voice: capture an utterance, transcribe, process, speak, then optionally listen again. It is not a streaming, full-duplex speech-to-speech engine. Use the Interrupt button to stop a reply and speak. Long pauses can be accommodated by switching off automatic sending.

The browser only contacts your existing backend. Permanent provider keys remain on that backend. No raw audio is stored by the application. Audio and text are processed by the providers, whose own retention policies apply; ordinary API plans should not be represented as zero retention.

## 2. Get the code onto a branch

If using the supplied PR, check out its branch. If using the ZIP, extract it outside the repository and follow its `README_FIRST.md`; its installer checks target files before copying.

For a new local checkout:

```bash
git clone https://github.com/Lakshay-2005/GCA-Website.git
cd GCA-Website
git switch -c feat/sage-smallest-voice
```

Use your existing GitHub access to the private repository. If already cloned, update `main` first while your working tree is clean, then create the feature branch. Do not paste code over uncommitted changes.

The supplied changes include complete files. The installation methods are alternatives: applying the PR and the ZIP is unnecessary.

## 3. Create the provider credentials

### Smallest

1. Open https://app.smallest.ai and create an API key in the API Keys section.
2. Add a small testing balance and set account spending controls if available.
3. Choose a Hindi/English voice from the **Lightning v3.1 Pro** catalogue. The included default is `meher`; confirm that this voice is available to your account and change the ID if necessary.
4. You do **not** need to create an Atoms hosted agent for this implementation.

### Gemini

1. Open https://aistudio.google.com/apikey and create a key for your project.
2. Enable billing and appropriate quotas for the data and usage you plan to process. Check the applicable data-use terms before real personal information is used.
3. The configured model is `gemini-3.5-flash-lite`. If your project lacks access, choose a supported Gemini model with GenerateContent and JSON-schema structured output, update `GEMINI_MODEL`, and run the diagnostic below.

Keep both keys out of screenshots, GitHub, client-side environment variables, and chat messages. Enter them into your own backend environment.

## 4. Configure the existing backend

Open a terminal in `backend/`. If you already have a `.env`, keep its database, JWT, telemetry, SMS, and deployment settings. Add these lines, replacing only the two credential placeholders and optionally the voice ID:

```dotenv
SAGE_ENABLED=true
SMALLEST_API_KEY=PASTE_YOUR_SMALLEST_KEY_HERE
SMALLEST_VOICE_ID=meher
GEMINI_API_KEY=PASTE_YOUR_GEMINI_KEY_HERE
GEMINI_MODEL=gemini-3.5-flash-lite
SAGE_DAILY_TURN_LIMIT=100
```

Keep the existing line below as it is. This controls the old keyword-command endpoint and is separate from the new Sage routes:

```dotenv
VOICE_PROVIDER=mock
```

For a new local environment only, copy `backend/.env.example` to `backend/.env` and fill in the **development** database and JWT values as documented in the repository. `.env` is ignored by Git. Do not overwrite a configured `.env` with the template.

No package dependency changes are required. Node 22 or later is recommended, matching the repository's CI.

```bash
npm ci
npx prisma generate
npx prisma migrate deploy
npm run dev
```

Run migrations on a development/staging database first. The new migration is additive: it creates Sage settings, sessions, turns, routines and usage counters. It does not delete existing health or account tables. Existing deployments should take their normal database backup before applying migrations.

## 5. Check the actual API keys before using personal data

From `backend/`, in another terminal:

```bash
node scripts/check-sage.mjs
```

This opt-in diagnostic makes three small billable requests using a synthetic Hindi reminder: TTS, STT of the generated speech, and a Gemini structured-output request. It prints results, not keys. Review the synthetic transcript; a technically successful transcription is not evidence that it understands every elder's voice.

If it reports 401/403, check the relevant key/account permissions. If it reports 404, verify the selected model and voice. For 429, check quota/balance and wait before retrying. A provider failure should not lead to a reminder-success message.

The provider diagnostic has not been run with your credentials as part of preparing this integration.

## 6. Configure and run the frontend

In `frontend/.env.local`, retain your existing API addresses. For local development:

```dotenv
NEXT_PUBLIC_API_BASE_URL=http://localhost:4000/api/v1
NEXT_PUBLIC_WS_URL=http://localhost:4000
```

There are **no provider API keys in this file**.

In a second terminal:

```bash
cd frontend
npm ci
npm run dev
```

Open http://localhost:3000, sign in using a real development elder account, and open **Talk** (`/elder/voice`). A caregiver/admin account cannot open an elder's voice session by supplying an elder ID.

## 7. First-use walkthrough

1. Open **My voice preferences → Change**.
2. Choose Hindi or English. Initially use the language the elder speaks most comfortably; Hindi can include familiar English words.
3. Choose **Only when I ask**, **Invite me for scheduled check-ins**, or **Reminders and practical assistance only**.
4. Set a check-in time if applicable, a comfortable speaking speed, and quiet hours. Times use the elder profile's IANA timezone, shown on screen.
5. Leave optional memory off initially. If enabled later, Sage only saves a proposed fact after the elder confirms it. The settings show the saved facts and offer deletion. Turning memory off deletes these facts.
6. Tap **Tap to speak**, allow the microphone, speak, then pause or press **Finished — send**. Stop audio turns off continued conversation and releases the microphone. It does not undo a server action already submitted.
7. Try conversation: “आज मेरा दिन थोड़ा अकेला लग रहा है।”
8. Try a real one-off reminder: “कल शाम आठ बजे Anika को फोन करना याद दिलाना।” Sage should repeat the subject, date and time. Select **Yes, confirm**, or say a plain yes while that proposal remains pending. Verify the reminder appears in **My reminders**.
9. Try “हर दिन शाम छह बजे पानी पीने की याद दिलाना।” Confirm it and check **Recurring reminders**. Cancel from that list when finished.
10. Ask for your last oxygen reading or next scheduled medicine. Stale and simulated readings must be described honestly. Sage does not label readings safe or diagnose a condition.
11. Request caregiver contact and confirm it. This creates an in-app contact request for linked caregivers; it does not place a telephone call.
12. Test voice emergency requests only in a staging household with test contacts and simulated external delivery. They use the existing SOS/fall workflow, without an extra conversational confirmation delay.

The actual language/intent model is probabilistic. Test Hindi, English, code-switching, quiet voices, negations (“I did not fall”), quoted examples, noise and pauses with the intended users before relying on voice for consequential requests. Existing Help controls remain available.

## 8. Spoken reminders and scheduled check-ins

The elder layout offers **Enable spoken reminders**. This is an explicit audio opt-in for the current browser session and works across elder screens. An enabled, visible page can speak newly received medication/personal reminder notifications. Quiet hours suppress automatic speech; the inbox still receives reminders. Old reminders are not automatically read aloud on returning later.

Scheduled check-ins create invitations at the chosen local times. If spoken reminders are enabled on an active page, the invitation can be read aloud. Sage never turns on the microphone automatically in response to a scheduled invitation and never treats silence as proof of an emergency.

The backend worker runs every 20 seconds for recurring reminders and check-ins. It must be enabled (`RUN_BACKGROUND_JOBS` must not be `false`) on an always-on backend. Existing one-off reminders use the existing reminder worker. Browser closure does not stop database scheduling, but a closed/locked browser cannot reliably speak or listen. Notifications remain in the inbox. Dependable out-of-app calls, push delivery, or a home hub need a separate implementation.

Repeated reminders use local wall-clock time. Nonexistent daylight-saving times are skipped for subsequent recurring occurrences; ambiguous dates/times must be clarified before saving. A late recurring reminder is labelled late and is not automatically spoken by the reader.

## 9. Code map

```text
backend/
  .env.example                              additional server-only configuration
  scripts/check-sage.mjs                     opt-in synthetic live-provider diagnostic
  prisma/schema.prisma                      additive Sage models
  prisma/migrations/20261119120000_sage_voice/migration.sql
  src/integrations/sage/
    sage.config.ts                          enable flag, keys, model, daily turn allowance
    sage.prompt.ts                          full editable Sage system prompt
    sage.providers.ts                       Pulse, Gemini and Lightning HTTP adapters
  src/validators/sage.schema.ts              strict API contracts
  src/services/sage.service.ts              ownership, sessions, confirmations and actions
  src/services/sage.schedule.ts             timezone, recurrence and quiet-hour helpers
  src/jobs/sage.job.ts                       recurring reminders, check-ins and retention
  src/jobs/index.ts                          starts the Sage worker
  src/routes/v1/sage.routes.ts               authenticated Sage endpoints
  src/routes/v1/voice.routes.ts              mounts /voice/sage
  src/services/reminder.service.ts           stable IDs for confirmed voice reminders
  src/services/notification.service.ts       stable IDs for caregiver requests
  tests/sageSchedule.test.ts
  tests/sageProviders.test.ts
  tests/integration/sage.test.ts
frontend/
  public/sage-capture.js                     same-origin AudioWorklet, compatible with CSP
  src/lib/sage-api.ts                        uses existing JWT/refresh flow
  src/hooks/useSageAudio.ts                  microphone, VAD, WAV and audio playback
  src/components/domain/SagePanel.tsx        conversation and preferences
  src/components/domain/SageReminderAudio.tsx
  src/app/elder/voice/page.tsx               integrates Sage + existing reminder form
  src/app/elder/layout.tsx                   session-opt-in spoken reminder reader
  tests/sageAudio.test.ts
  tests/SagePanel.test.tsx
```

To change personality, edit **`backend/src/integrations/sage/sage.prompt.ts`** and redeploy the backend. The prompt is server-side; a dashboard agent is not involved. Keep permission checks and confirmation handling in code even when editing the prompt.

## 10. What a voice request does

The frontend captures up to 44 seconds of mono audio and encodes it as a 16 kHz PCM WAV. Pulse transcribes it. The authenticated backend sends the transcript, a small amount of recent conversation, approved memories (if enabled), and local time to Gemini. It validates the structured proposal.

Reads go to the existing permission-enforced services. Non-emergency changes create a five-minute server-bound confirmation. Confirming a reminder persists it using a stable action ID before returning a success response. Gemini has no direct database connection, no SQL tool, no arbitrary URL tool, and cannot select another elder. SOS/fall proposals enter the existing alert services. The completed response is converted to audio; replay uses the already downloaded audio.

A turn's request ID is replayed from its stored result after completion. Simultaneous work in one session is locked. If a request fails after a server action, the UI asks the user to check the relevant screen before repeating; this does not claim exactly-once delivery to external people.

Temporary conversation context expires after 30 minutes; the cleanup worker removes it on its next five-minute sweep. **End & clear conversation** deletes that session immediately. Explicit saved companion interests are separate and deletable. Usage counters last up to seven days. Care actions use the existing audit log. Provider retention and infrastructure backups are separate from these application deletion rules.

## 11. Limits and cost controls

Defaults per elder and UTC day:

- 100 new voice/chat turns (configurable with `SAGE_DAILY_TURN_LIMIT`). Confirmation turns count too.
- 1,200 seconds of submitted STT audio.
- 20,000 characters of generated TTS.
- Up to two server speech-generation attempts per completed response; replay is local.
- 35 Sage API requests per minute per authenticated user, counted by the existing in-process limiter.
- Three live conversation sessions per elder; each expires after 30 minutes.

Ending a session does not reset daily usage. Failed paid-provider attempts consume the reserved allowance. These limits reserve usage before calling a provider; they are not a guarantee of the final bill. Configure provider-level account budgets too. With multiple backend instances, move the per-minute limiter to a shared store before scaling; database counters already persist across instances.

The STT path here uses pre-recorded HTTP pricing, not streaming pricing. Published speech rates at preparation were approximately $0.003 per STT minute and $0.195 per 10,000 Pro TTS characters, subject to account/region changes. Gemini and hosting are additional. Check actual account rates and measure a small set of real-length conversations before setting a family subscription price. Do not stream a silent microphone all day.

## 12. Tests and PR workflow

Use a disposable PostgreSQL database for backend tests, not the live Neon database. The existing GitHub Actions workflow provides one. Integration suites run serially because several suites invoke database-wide workers.

From `backend/`:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

From `frontend/`:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

Provider requests are mocked in automated tests. Test the actual providers with `node scripts/check-sage.mjs`, then test microphone permissions, playback, noise and pauses on your target Android/iPhone/browser combinations. The automated suite does not certify speech recognition or clinical safety.

After reviewing changes, from the repository root:

```bash
git status
git -c core.whitespace=cr-at-eol diff --check
git add backend frontend docs/SAGE_VOICE_SETUP.md
git commit -m "Integrate Sage voice with Smallest and Gemini"
git push -u origin feat/sage-smallest-voice
```

Open the PR against `main`, review CI, and use a staging backend for the Vercel preview. Do not connect preview actions to real caregivers or a production database during testing.

## 13. Deploy to the existing hosts

1. Create a staging database branch/copy and a staging backend deployment.
2. Apply `npx prisma migrate deploy` to staging.
3. Put provider keys and Sage settings into the **backend host** environment. Keep the backend's existing database/JWT/telemetry configuration.
4. Build the backend with `npm ci && npx prisma generate && npm run build`; start with `npm start`. Use an always-on instance for its workers.
5. Set `CORS_ORIGIN` to the exact frontend origin(s). Keep JWT secrets distinct and sufficiently long as already required by the repository.
6. In the Vercel **Preview** environment, set `NEXT_PUBLIC_API_BASE_URL` to `https://YOUR-STAGING-BACKEND/api/v1` and `NEXT_PUBLIC_WS_URL` to that backend's origin, then rebuild the preview. Next public variables are build-time configuration.
7. Complete the first-use tests above. HTTPS is required for the microphone outside localhost. The same-origin worklet file avoids weakening your existing CSP.
8. After review/merge, apply the additive migration to production, configure the backend provider keys, deploy backend, then deploy the frontend pointed at that backend. Do not run demo seeding against real users.
9. For a quick stop of new provider calls, set `SAGE_ENABLED=false` on the backend and restart/redeploy. Existing application controls remain; existing inbox data and tables are retained. Do not drop tables for rollback.

## 14. Troubleshooting

| Symptom | Check |
|---|---|
| Voice not configured | Backend `SAGE_ENABLED`, both keys, backend restart and correct API URL |
| New endpoints return 404 | Backend version/route mount, frontend's API base, stale deployment |
| Prisma says a Sage table is missing | Apply the included migration to the database that backend actually uses |
| Login works but microphone is blocked | HTTPS, browser microphone permission, OS settings, mic already in use |
| Recording works but no words recognised | Selected language, mic level, VAD pauses; try manual sending and typed input |
| TTS returns 400 | Pro voice ID and `lightning_v3.1_pro` must match |
| Response is visible but silent | Tap replay/enable audio; check autoplay permission, volume and quiet hours |
| Reminder saved but nothing speaks | Always-on workers, due time/timezone, active visible page, spoken reminder opt-in, quiet hours |
| Caregiver says no call arrived | This feature sends an in-app request; telephony is separate |
| Confirmation expired | Proposals last five minutes; ask again and review the new date/time |
| Conversation expired | End/clear and start again; sessions last 30 minutes |
| 429 voice allowance | Respect the allowance, use existing controls, review provider spend before increasing caps |

## 15. Boundaries of this integration

Included: companionship and everyday assistance in Hindi/English, elder-controlled interaction preferences, real personal reminders, current-record queries, caregiver inbox requests, voice requests into existing SOS/fall handling, check-in invitations and spoken reminders on an active browser.

Separate work: a wake word or room-wide always-on assistant; reliable speech when the browser is closed; telephone/ambulance calling; personalised medical-baseline analysis; knee-sensor prediction; clinical validation; additional languages beyond the initial two; verified community events and invitations. The prompt does not pretend these exist. Existing wearable and emergency workflows continue independently of voice.

## Official references

- Smallest STT: https://docs.smallest.ai/api-reference/models/speech-to-text/transcribe
- Smallest TTS: https://docs.smallest.ai/api-reference/models/text-to-speech/synthesize-speech
- Smallest model pricing: https://smallest.ai/pricing/models
- Gemini structured output: https://ai.google.dev/gemini-api/docs/structured-output
- Gemini models: https://ai.google.dev/gemini-api/docs/models
- Browser autoplay: https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay
